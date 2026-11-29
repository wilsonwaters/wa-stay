/**
 * Stay Rottnest's security check, network-free (§12.41): its site answered 2.2.0's first live
 * check with Cloudflare's challenge. Here the fixtures answer every search with a made-up
 * challenge page (a 503 titled "Just a moment...", as Cloudflare's own is), so:
 *
 * - once its notice is accepted, Explore asks once, is turned away, and offers the security
 *   check once, above the list, calmly; Geordie Bay's card says why it has no count;
 * - on Geordie Bay's page, Check availability asks nothing more (the challenge's cool-down) and
 *   offers "Open security check";
 * - the window it opens loads Stay Rottnest's own page on the provider's partition, which
 *   fixture mode's network guard cancels, so the window closes itself and the card says it
 *   couldn't open. That cancelled page load is the only request that left the fixtures.
 *
 * Passing the check is the person's, in Stay Rottnest's real page; the window's handling is
 * `tests/unit/providers/verification.test.ts`'s. Roles and accessible names only.
 */

import fs from 'fs';
import path from 'path';
import { addDays, todayIn } from '../../src/shared/utils/calendar-date';
import { openDayMorning, ordinaryDates } from './support/rottnest';
import { currentRoute } from './support/shell';
import { expect, test, withoutGuardedRequests, withoutRemoteImages } from './support/wa-stay';

const HTTP_FIXTURES = path.join(__dirname, 'fixtures', 'http');
const PERTH = 'Australia/Perth';
const OFFER = 'Stay Rottnest asks you to pass its security check before WA Stay can check dates.';
const CARD_LINE = "Pass Stay Rottnest's security check to see dates";
const TITLE = 'Before WA Stay checks Stay Rottnest';
const CONFIRM = 'I understand, and I want WA Stay to check Stay Rottnest for me';
/** Made up for this test, in the shape of Cloudflare's challenge page: not a capture. */
const CHALLENGE =
  '<!DOCTYPE html><html><head><title>Just a moment...</title></head>' +
  '<body><script>window._cf_chl_opt = {};</script></body></html>';

test("Stay Rottnest's security check is offered, never answered, and its window opens Stay Rottnest's own page", async ({
  launchWaStay,
  tempDir,
}) => {
  test.skip(openDayMorning(), "Stay Rottnest's checks pause on an Open Day morning");
  test.setTimeout(90_000);
  const fixtures = tempDir('rottnest-security-check');
  fs.cpSync(HTTP_FIXTURES, fixtures, { recursive: true });
  fs.writeFileSync(path.join(fixtures, 'rottnest', 'challenge.html'), CHALLENGE);
  fs.writeFileSync(
    path.join(fixtures, 'rottnest', 'manifest.json'),
    JSON.stringify({
      routes: [
        {
          method: 'GET',
          path: '/rates-room1',
          query: { hotel: '62607' },
          status: 503,
          file: 'challenge.html',
        },
      ],
    })
  );

  const wa = await launchWaStay({
    providers: ['rottnest'],
    env: { WA_STAY_E2E_FIXTURES_DIR: fixtures },
  });
  const { window } = wa;
  const results = window.getByRole('region', { name: 'Results' });
  await expect(results.getByRole('heading', { level: 2, name: '9 places' })).toBeVisible({
    timeout: 30_000,
  });

  // 1. Dates on Explore (two nights its booking rules allow), and the notice accepted: the
  // search is turned away
  const { arrival, departure } = ordinaryDates(addDays(todayIn(PERTH), 1));
  await window.evaluate((hash) => {
    location.hash = hash;
  }, `#/?arrival=${arrival}&departure=${departure}`);
  await expect.poll(() => currentRoute(window)).toContain(`arrival=${arrival}`);
  await window.getByRole('button', { name: "Read Stay Rottnest's notice" }).click();
  const dialog = window.getByRole('dialog', { name: TITLE });
  await dialog.getByRole('checkbox', { name: CONFIRM }).check();
  await dialog.getByRole('button', { name: 'Continue' }).click();

  // 2. The security check is offered once, calmly; the cards say why they have no count
  const offer = window.getByText(OFFER);
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await expect(window.getByRole('alert')).toHaveCount(0);
  await expect(window.getByRole('button', { name: 'Open security check' })).toHaveCount(1);
  const geordie = results.getByRole('link', { name: 'Geordie Bay', exact: true });
  await expect(geordie).toHaveAccessibleDescription(new RegExp(CARD_LINE));

  // 3. Geordie Bay's page: Check availability asks nothing more, and offers the check
  await window.evaluate((hash) => {
    location.hash = hash;
  }, `#/places/rottnest/geordie-bay?arrival=${arrival}&departure=${departure}&adults=2`);
  await expect(window.getByRole('heading', { level: 1, name: 'Geordie Bay' })).toBeVisible({
    timeout: 20_000,
  });
  const card = window.getByRole('region', { name: 'Check your dates' });
  await card.getByRole('button', { name: 'Check availability' }).click();
  await expect(card.getByText(OFFER)).toBeVisible({ timeout: 20_000 });

  // 4. The window opens Stay Rottnest's own page, which fixture mode cancels: it says so
  await card.getByRole('button', { name: 'Open security check' }).click();
  await expect(
    card.getByText(`${OFFER} Couldn't open Stay Rottnest's security check. Try again.`)
  ).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('button', { name: 'Open security check' })).toBeEnabled();

  // Only the window's own page load left the fixtures, and the guard cancelled it
  const requests = withoutRemoteImages(wa.unexpectedRequests());
  expect(requests.length).toBeGreaterThan(0);
  expect(
    requests.filter((request) => !request.url.startsWith('https://bookings.stayrottnest.com/'))
  ).toEqual([]);
  expect(withoutGuardedRequests(await wa.consoleErrors(), requests)).toEqual([]);
});
