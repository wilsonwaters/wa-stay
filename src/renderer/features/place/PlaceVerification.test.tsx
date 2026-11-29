/**
 * A place whose provider's site asks for a security check (§12.41): a check main answers with
 * `VERIFICATION_REQUIRED` says so and offers "Open security check". Passing it in the window
 * asks the check again by itself; closing the window first asks nothing; a window that could
 * not open says so.
 */
import { configure, screen, waitFor, within } from '@testing-library/react';
import { availabilityFor, placeDetail } from '../../../../tests/fixtures/catalog/place-detail';
import { placeApi } from '../../../../tests/utils/renderer/catalog';
import { fail, ok, ROTTNEST_MANIFEST } from '../../../../tests/utils/renderer/createMockApi';
import { renderWithApp } from '../../../../tests/utils/renderer/renderWithApp';
import type { StayQuery } from '../../../shared/types/provider.types';

configure({ asyncUtilTimeout: 4000 });

const STAY = '?arrival=2099-11-06&departure=2099-11-08&adults=2';
const ASKS =
  "Stay Rottnest asks for its security check. Pass it in WA Stay's window, or WA Stay won't ask again until 6 Nov 9:38 am.";
const NEEDED = 'Stay Rottnest asks you to pass its security check before WA Stay can check dates.';
const UNITS = [
  { unitId: 'GPV04', unitName: 'Geordie Bay Premium View - 4 Beds', unitKind: 'cabin' as const },
];
const GEORDIE = placeDetail({
  key: 'rottnest:geordie-bay',
  providerId: 'rottnest',
  externalId: 'geordie-bay',
  name: 'Geordie Bay',
  kind: 'cabin',
  imageUrls: [],
  units: UNITS,
  unitCount: 1,
  unitsAreTypes: true,
  releaseInfo: undefined,
});

function setup(answer: 'verified' | 'closed' | 'failed' = 'verified') {
  let challenged = true;
  const notice = jest.fn(async () =>
    ok({
      providerId: 'rottnest',
      required: true,
      accepted: true,
      version: ROTTNEST_MANIFEST.notice!.version,
      acceptedAt: '2026-11-29T02:00:00.000Z',
    })
  );
  const checkLocation = jest.fn(async (_key: string, stay: StayQuery) =>
    challenged
      ? fail(ASKS, 'VERIFICATION_REQUIRED')
      : ok({ ...availabilityFor(stay, { fully: 1, partly: 0 }, UNITS), key: GEORDIE.key })
  );
  const verify = jest.fn(async () => {
    if (answer === 'failed')
      return fail("Stay Rottnest's page could not be loaded", 'PROVIDER_ERROR');
    challenged = answer !== 'verified';
    return ok({ providerId: 'rottnest', verified: answer === 'verified' });
  });
  const api = placeApi({
    detail: GEORDIE,
    items: [GEORDIE],
    catalog: { checkLocation },
    stubs: {
      providers: { list: jest.fn().mockResolvedValue(ok([ROTTNEST_MANIFEST])), notice, verify },
    },
  });
  return {
    ...renderWithApp({ route: `/places/rottnest/geordie-bay${STAY}`, api }),
    notice,
    checkLocation,
    verify,
  };
}

const card = () => screen.getByRole('region', { name: 'Check your dates' });
const checkButton = () => within(card()).getByRole('button', { name: 'Check availability' });

async function checkAndGetAsked(setupResult: ReturnType<typeof setup>) {
  const { user, notice } = setupResult;
  await screen.findByRole('heading', { level: 1, name: 'Geordie Bay' });
  await waitFor(() => expect(notice).toHaveBeenCalledWith('rottnest'));
  await user.click(checkButton());
  return within(card()).findByText(NEEDED);
}

describe("Place page: a provider's security check", () => {
  it('says the check needs its security check, and passing it in the window checks again', async () => {
    const rendered = setup('verified');
    const line = await checkAndGetAsked(rendered);
    expect(line.closest('[role="status"]')).not.toBeNull();
    expect(within(card()).queryByRole('alert')).toBeNull();

    await rendered.user.click(within(card()).getByRole('button', { name: 'Open security check' }));
    expect(rendered.verify).toHaveBeenCalledWith(
      'rottnest',
      expect.objectContaining({ arrival: '2099-11-06', departure: '2099-11-08', adults: 2 })
    );
    expect(await screen.findByRole('region', { name: 'Availability' })).toBeVisible();
    expect(rendered.checkLocation).toHaveBeenCalledTimes(2);
    expect(within(card()).queryByText(NEEDED)).toBeNull();
  });

  it('asks nothing again when the window is closed before the check is passed', async () => {
    const rendered = setup('closed');
    await checkAndGetAsked(rendered);
    await rendered.user.click(within(card()).getByRole('button', { name: 'Open security check' }));
    await waitFor(() => expect(rendered.verify).toHaveBeenCalledTimes(1));
    expect(
      await within(card()).findByRole('button', { name: 'Open security check' })
    ).toBeEnabled();
    expect(rendered.checkLocation).toHaveBeenCalledTimes(1);
    expect(within(card()).getByText(NEEDED)).toBeVisible();
  });

  it("says so when the security check's window couldn't open", async () => {
    const rendered = setup('failed');
    await checkAndGetAsked(rendered);
    await rendered.user.click(within(card()).getByRole('button', { name: 'Open security check' }));
    expect(
      await within(card()).findByText(
        `${NEEDED} Couldn't open Stay Rottnest's security check. Try again.`
      )
    ).toBeVisible();
    expect(rendered.checkLocation).toHaveBeenCalledTimes(1);
  });
});
