/**
 * `ProviderVerifications` (`src/main/providers/verification.ts`, architecture-notes §12.41): a
 * provider's security check, passed by the person in a window on the provider's partition. It
 * counts as passed once a 2xx page on the provider's origins has loaded; then, after the settle
 * time, the provider's `verified()` runs and the window closes. Closing the window first answers
 * `verified: false`; one window per provider; the notice comes first.
 */

import { ProviderVerifications } from '@main/providers/verification';
import { ProviderCapabilityError, ProviderError } from '@main/providers/sdk/errors';
import type { AccommodationProvider } from '@main/providers/sdk/provider';
import { AppError } from '@main/utils/app-error';
import type { StayQuery } from '@shared/types/provider.types';
import { createMemoryLogger } from '@tests/utils/fake-provider';
import { FakeOpener } from '@tests/utils/fake-provider-windows';

const ORIGIN = 'https://bookings.fake.example';
const SEARCH = `${ORIGIN}/search`;
const STAY: StayQuery = { arrival: '2027-03-01', departure: '2027-03-03', adults: 2 };
const SETTLE_MS = 2000;

function provider(withVerification = true) {
  const verified = jest.fn(async () => undefined);
  const url = jest.fn((stay?: StayQuery) => (stay ? `${SEARCH}?arrival=${stay.arrival}` : SEARCH));
  const fake = {
    manifest: { id: 'fake', shortName: 'Fake Stays' },
    ...(withVerification ? { verification: { origins: [ORIGIN], url, verified } } : {}),
  } as unknown as AccommodationProvider;
  return { fake, verified, url };
}

function setup(options: { withVerification?: boolean; noticeAccepted?: boolean } = {}): ReturnType<
  typeof provider
> & {
  service: ProviderVerifications;
  opener: FakeOpener;
  logger: ReturnType<typeof createMemoryLogger>;
} {
  const made = provider(options.withVerification ?? true);
  const opener = new FakeOpener();
  const logger = createMemoryLogger();
  const service = new ProviderVerifications({
    providers: { get: () => made.fake },
    windows: opener,
    assertNotice: () => {
      if (options.noticeAccepted === false) {
        throw new AppError('NOTICE_REQUIRED', "Read and accept Fake Stays's notice first.");
      }
    },
    logger,
    timings: { settleMs: SETTLE_MS },
  });
  return { ...made, service, opener, logger };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('ProviderVerifications.verify', () => {
  it("opens the provider's page for the stay, and answers once a 2xx page there has loaded and settled", async () => {
    const { service, opener, verified, url } = setup();
    const answer = service.verify('fake', STAY);

    expect(url).toHaveBeenCalledWith(STAY);
    expect(opener.requests).toEqual([
      {
        providerId: 'fake',
        providerName: 'Fake Stays',
        kind: 'verification',
        url: `${SEARCH}?arrival=2027-03-01`,
        allowedOrigins: [ORIGIN],
        openBlockedExternally: true,
      },
    ]);
    const window = opener.last;

    // The security check's own page (403), and the page once it is passed (200)
    window.showPage(`${SEARCH}?arrival=2027-03-01`, { status: 403 });
    jest.advanceTimersByTime(SETTLE_MS);
    expect(verified).not.toHaveBeenCalled();
    window.showPage(`${SEARCH}?arrival=2027-03-01`);
    expect(window.closed).toBe(false);
    jest.advanceTimersByTime(SETTLE_MS);

    await expect(answer).resolves.toEqual({ providerId: 'fake', verified: true });
    expect(verified).toHaveBeenCalledTimes(1);
    expect(window.closed).toBe(true);
  });

  it('opens its search page without a stay', async () => {
    const { service, opener, url } = setup();
    void service.verify('fake');
    expect(url).toHaveBeenCalledWith(undefined);
    expect(opener.last.url).toBe(SEARCH);
  });

  it('answers not verified when the person closes the window before passing the check', async () => {
    const { service, opener, verified, logger } = setup();
    const answer = service.verify('fake', STAY);
    // A 2xx page on another origin is not the check passed
    opener.last.showPage('https://elsewhere.example/');
    opener.last.close();

    await expect(answer).resolves.toEqual({ providerId: 'fake', verified: false });
    expect(verified).not.toHaveBeenCalled();
    expect(logger.lines.map((line) => line.message)).toContain(
      'Security check window closed before the check was passed'
    );
  });

  it('still answers verified when the window closes while the passed page settles', async () => {
    const { service, opener, verified } = setup();
    const answer = service.verify('fake', STAY);
    opener.last.showPage(SEARCH);
    opener.last.close();
    jest.advanceTimersByTime(SETTLE_MS);
    await expect(answer).resolves.toEqual({ providerId: 'fake', verified: true });
    expect(verified).toHaveBeenCalledTimes(1);
  });

  it('keeps one window per provider: a second call focuses it and shares its answer', async () => {
    const { service, opener } = setup();
    const first = service.verify('fake', STAY);
    const second = service.verify('fake', STAY);
    expect(opener.windows).toHaveLength(1);
    await Promise.resolve();
    expect(opener.last.focused).toBe(1);
    opener.last.close();
    await expect(first).resolves.toMatchObject({ verified: false });
    await expect(second).resolves.toMatchObject({ verified: false });

    // Once it has closed, a new call opens a new window
    void service.verify('fake', STAY);
    expect(opener.windows).toHaveLength(2);
  });

  it("rejects with the window's failure when its first page fails, and opens anew next time", async () => {
    const { service, opener, verified } = setup();
    const answer = service.verify('fake', STAY);
    opener.last.failFirstPage("Fake Stays's page could not be loaded (ERR_FAILED)");
    await expect(answer).rejects.toBeInstanceOf(ProviderError);
    expect(verified).not.toHaveBeenCalled();
    void service.verify('fake', STAY);
    expect(opener.windows).toHaveLength(2);
  });

  it("rejects when the provider can't end the check's cool-down", async () => {
    const { service, opener, verified } = setup();
    verified.mockRejectedValueOnce(new Error('state unavailable'));
    const answer = service.verify('fake', STAY);
    opener.last.showPage(SEARCH);
    jest.advanceTimersByTime(SETTLE_MS);
    await expect(answer).rejects.toThrow('state unavailable');
    expect(opener.last.closed).toBe(true);
  });

  it('is CAPABILITY for a provider whose site asks for no check, and opens nothing', async () => {
    const { service, opener } = setup({ withVerification: false });
    await expect(service.verify('fake', STAY)).rejects.toBeInstanceOf(ProviderCapabilityError);
    expect(opener.requests).toHaveLength(0);
  });

  it("is NOTICE_REQUIRED before the provider's notice is accepted, and opens nothing", async () => {
    const { service, opener } = setup({ noticeAccepted: false });
    await expect(service.verify('fake', STAY)).rejects.toMatchObject({ code: 'NOTICE_REQUIRED' });
    expect(opener.requests).toHaveLength(0);
  });
});
