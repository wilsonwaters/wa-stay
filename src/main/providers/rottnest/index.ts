/**
 * Stay Rottnest: Rottnest Island's accommodation, booked through the Rottnest Island
 * Authority's Stay Rottnest, WA Stay's third provider. Its nine precincts are on Explore with
 * their room types; one search of Stay Rottnest's results page answers a stay for the whole
 * island, which the place page's check and Explore's free counts share, when the person asks.
 * Nothing holds, carts or books: links go to Stay Rottnest's own search, and the person books
 * there. Stay Rottnest's site asks for Cloudflare's security check, which the person passes in
 * WA Stay's window (`verification`, architecture-notes §12.41), so there are no watches.
 *
 * - `manifest.ts`: who Stay Rottnest is, what the module does, and its limits;
 * - `precincts.ts`: the precincts and their room types, a seed of facts (no request per sync);
 * - `catalog.ts`: the catalogue, from the seed;
 * - `availability.ts` and `results-page.ts`: the shared search and its reading;
 * - `open-days.ts`: Stay Rottnest's Open Days, for the client's Open Day pause;
 * - `release.ts`: whether a stay is on sale yet, and when it opens (the 5/3 rule included);
 * - `release-policy.ts`: Site Sniper's Open Day plans, which only remind (`open_day` mode);
 * - `rules.ts`, with `booking-guides.ts` and `public-holidays.ts`: Stay Rottnest's published
 *   booking rules (`stayRules`), so a stay they refuse, or one not on sale yet, is never asked;
 * - `links.ts`: Stay Rottnest's own pages, never its booking step;
 * - `client.ts`: every request, `GET /rates-room1` only, with the block cool-down, and the end
 *   of a challenge's cool-down once the person passed the security check.
 *
 * **Terms** (`ai-state/research/rottnest-terms.md`). Clause 4 of Stay Rottnest's booking terms
 * says bookings may not be "made or assisted by the use of automated software", naming "web
 * scraping, data mining, rate shopping, booking"; RIA may cancel a suspect booking without
 * refund and block IP addresses. The stakeholder decided to offer checks knowing that (brief
 * Project 3, T1; the automatic watch went when Stay Rottnest's security check answered the first
 * live check, §12.41), and the review's §9 sets their conditions, which this module keeps:
 * 2. notify only: nothing but `GET /rates-room1`, never a hold, cart, form or the booking step;
 * 3. slow: one request at a time, 60 s apart in the background, one shared search per stay and
 *    party, and only what the person asks for;
 * 4. quiet on Open Day mornings (5:30 am to noon Perth);
 * 5. no evasion: the app's one browser identity, no redirect followed, and a block, challenge
 *    or waiting room stops every request for 12 hours, doubling to 7 days; a security check is
 *    passed by the person in Stay Rottnest's own page, never by WA Stay;
 * 6. anonymous: no account, no cookie of the person's;
 * 7. facts only: no RIA photos, descriptions, maps or logos, in the seed or the fixtures.
 * Condition 1, the person's own acceptance of a notice before anything is sent, is the core's.
 */

import { defineProvider, type ProviderModules } from '../sdk/provider';
import type { ProviderContext } from '../sdk/context';
import { createRottnestAvailability } from './availability';
import { createRottnestCatalog } from './catalog';
import { RottnestClient } from './client';
import { ROTTNEST_BOOKINGS_URL, rottnestLinks, searchUrl } from './links';
import { rottnestManifest } from './manifest';
import { describeOpenDays } from './release';
import { createRottnestReleasePolicy } from './release-policy';
import { createRottnestRules } from './rules';

export { ROTTNEST_BOOKINGS_URL, ROTTNEST_SITE_URL, rottnestLinks, searchUrl } from './links';
export { ROTTNEST_PRECINCTS } from './precincts';
export { ROTTNEST_PROVIDER_ID, rottnestManifest } from './manifest';

/** The Stay Rottnest modules for `ctx`. */
export function createRottnestModules(ctx: ProviderContext): ProviderModules {
  const client = new RottnestClient({
    providerId: ctx.id,
    providerName: ctx.manifest.name,
    http: ctx.http,
    state: ctx.state,
    logger: ctx.logger,
    clock: ctx.clock,
    maxConcurrent: ctx.limits.maxConcurrentRequests,
  });
  const stayRules = createRottnestRules();
  const availability = createRottnestAvailability({ ctx, client, rules: stayRules });
  return {
    links: rottnestLinks,
    catalog: createRottnestCatalog({
      ctx,
      links: rottnestLinks,
      // The place's booking rules: how its stays go on sale (no request)
      release: { describe: async () => describeOpenDays(ctx.clock()) },
    }),
    availability: { check: availability.check, search: availability.search },
    stayRules,
    // Its security check, passed by the person in a window on this partition: the search they
    // were checking (or Stay Rottnest's search page), then the challenge's cool-down ends
    verification: {
      origins: [ROTTNEST_BOOKINGS_URL],
      url: (stay) => (stay ? searchUrl(stay) : `${ROTTNEST_BOOKINGS_URL}/search-rates`),
      verified: () => client.liftChallenge(),
    },
    // Open Day plans only: reminders, never a check at the release
    release: createRottnestReleasePolicy(ctx, stayRules),
    async dispose() {
      availability.dispose();
    },
  };
}

/** What `BUILT_IN_PROVIDERS` in `src/main/providers/index.ts` registers. */
export const rottnestFactory = defineProvider(rottnestManifest, createRottnestModules);
