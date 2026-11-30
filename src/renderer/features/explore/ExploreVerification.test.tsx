/**
 * Explore with dates and a provider whose site asks for a security check (§12.41): main lists
 * it as `verification`. Explore offers the check once, above the list, calmly; its cards say
 * why they have no count; passing it in the window asks that provider again, and no other.
 */
import { configure, screen, waitFor, within } from '@testing-library/react';
import { catalogApi, placeNamed } from '../../../../tests/utils/renderer/catalog';
import { ok, PARKSTAY_MANIFEST } from '../../../../tests/utils/renderer/createMockApi';
import { installFakeMap } from '../../../../tests/utils/renderer/fakeMapController';
import { ROTTNEST_MANIFEST } from '../../../../tests/utils/renderer/manifests';
import { renderWithApp } from '../../../../tests/utils/renderer/renderWithApp';
import type { LocationSummary } from '../../../shared/types/catalog.types';
import type { StayQuery } from '../../../shared/types/provider.types';
import { createMapboxController } from './map/mapboxController';

configure({ asyncUtilTimeout: 4000 });

jest.mock('./map/mapSupport', () => ({
  detectMapSupport: () => ({ available: false, reason: 'no-token' }),
}));
jest.mock('./map/mapboxController', () => ({ createMapboxController: jest.fn() }));

const YARDIE = placeNamed('Yardie Creek');
const GEORDIE: LocationSummary = {
  key: 'rottnest:geordie-bay',
  providerId: 'rottnest',
  externalId: 'geordie-bay',
  name: 'Geordie Bay',
  kind: 'cabin',
  bookingMode: 'online',
  lat: -31.9909,
  lng: 115.5227,
  area: { name: 'Rottnest Island', region: 'Swan' },
  imageUrls: [],
  amenities: [],
  unitKinds: ['cabin'],
};
const STAY = 'arrival=2099-11-06&departure=2099-11-08&adults=2';
const MESSAGE = 'Stay Rottnest asks for its security check.';
const OFFER = 'Stay Rottnest asks you to pass its security check before WA Stay can check dates.';

function setup() {
  let verified = false;
  const availability = jest.fn(async (_stay: StayQuery, options: { providerIds?: string[] }) => {
    const [id] = options.providerIds ?? [];
    if (id === 'rottnest') {
      return ok(
        verified
          ? { entries: [{ key: GEORDIE.key, availableUnits: 3 }], errors: [] }
          : {
              entries: [],
              errors: [{ providerId: 'rottnest', code: 'verification', message: MESSAGE }],
            }
      );
    }
    return ok({ entries: [{ key: YARDIE.key, availableUnits: 9, bookableUnits: 10 }], errors: [] });
  });
  const notice = jest.fn(async () =>
    ok({
      providerId: 'rottnest',
      required: true,
      accepted: true,
      version: ROTTNEST_MANIFEST.notice!.version,
      acceptedAt: '2026-11-29T02:00:00.000Z',
    })
  );
  const verify = jest.fn(async () => {
    verified = true;
    return ok({ providerId: 'rottnest', verified: true });
  });
  const stubs = catalogApi({
    items: [YARDIE, GEORDIE],
    catalog: { availability },
    stubs: {
      providers: {
        list: jest.fn().mockResolvedValue(ok([PARKSTAY_MANIFEST, ROTTNEST_MANIFEST])),
        notice,
        verify,
      },
    },
  });
  return { ...renderWithApp({ route: `/?${STAY}`, api: stubs }), availability, verify };
}

beforeEach(() => {
  installFakeMap(jest.mocked(createMapboxController));
  Element.prototype.scrollIntoView = jest.fn();
});

const results = () => screen.getByRole('region', { name: 'Results' });
const card = (name: string) => within(results()).getByRole('link', { name });

describe('Explore: a provider whose site asks for a security check', () => {
  it('offers the check once, calmly; its cards say why they have no count; the others count as usual', async () => {
    setup();
    const offer = await screen.findByText(OFFER);
    expect(offer.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      await within(card('Geordie Bay')).findByText(
        "Pass Stay Rottnest's security check to see dates"
      )
    ).toBeInTheDocument();
    expect(within(card('Yardie Creek')).getByText('9 of 10 sites available')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Open security check' })).toHaveLength(1);
  });

  it('passing it in the window asks Stay Rottnest again, and no other provider', async () => {
    const { user, availability, verify } = setup();
    const open = await screen.findByRole('button', { name: 'Open security check' });
    availability.mockClear();
    await user.click(open);

    expect(await within(card('Geordie Bay')).findByText('3 cabins free')).toBeInTheDocument();
    expect(verify).toHaveBeenCalledWith(
      'rottnest',
      expect.objectContaining({ arrival: '2099-11-06', departure: '2099-11-08', adults: 2 })
    );
    expect(availability).toHaveBeenCalledTimes(1);
    expect(availability).toHaveBeenCalledWith(expect.anything(), { providerIds: ['rottnest'] });
    await waitFor(() => expect(screen.queryByText(OFFER)).toBeNull());
  });
});
