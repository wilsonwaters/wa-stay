/**
 * Stay Rottnest: who the provider is and what it can do. The registry validates this manifest,
 * and the renderer and the core services read everything about the provider from it: no other
 * code in the app names it.
 *
 * Rottnest Island's precincts are on Explore, each with its room types; a stay's availability
 * is checked when the person asks, on the place page and for Explore's free counts, from one
 * search of Stay Rottnest's results page for the island (`availability.ts`). Nothing holds,
 * carts or books: the person books on Stay Rottnest's own site. The stakeholder chose this
 * knowing clause 4 of Stay Rottnest's terms (automated software; `ai-state/research/rottnest-
 * terms.md` §9), and its limits are the terms review's: one request at a time, 60 s apart in
 * the background. Before WA Stay sends Stay Rottnest anything, each person reads and accepts
 * the notice below (§9.1): the core sends nothing until then (architecture-notes §12.37).
 *
 * Stay Rottnest's booking engine screens requests with Cloudflare's security check, and
 * answered 2.2.0's first live check with one. The person passes it in a window when a check
 * they started needs it (`verification`, architecture-notes §12.41); nothing in WA Stay answers
 * it, so nothing can check in the background: there are no watches.
 */

import type { ProviderManifest } from '@shared/types/provider.types';
import { ROTTNEST_SITE_URL } from './links';

export const ROTTNEST_PROVIDER_ID = 'rottnest';

export const rottnestManifest: ProviderManifest = {
  // Stored in every watch, snipe, booking and notification, so it never changes once shipped.
  id: ROTTNEST_PROVIDER_ID,
  // The booking service's own name, as people know it ("Search on Stay Rottnest").
  name: 'Stay Rottnest',
  shortName: 'Stay Rottnest',
  description:
    "Villas, cottages, cabins, the hostel and camping on Rottnest Island, from the Rottnest Island Authority's Stay Rottnest.",
  website: ROTTNEST_SITE_URL,
  integration: 'api',
  // A plain text monogram, never RIA's logo, on the app's coral (`--ws-coral-700`): apart from
  // ParkStay's green and RAC's slate. White on it passes WCAG AA.
  brand: { color: '#9E3819', monogram: 'SR' },
  // Self-contained precincts are cabins, the Campground a campground, Kingstown "a place to stay"
  locationKinds: ['cabin', 'campground', 'other'],
  timezone: 'Australia/Perth',
  currency: 'AUD',
  capabilities: {
    // The nine precincts from the seed (`precincts.ts`), each room type a unit.
    catalog: true,
    catalogMode: 'full',
    // One search answers for every room type on the island, for the whole stay.
    availability: true,
    // Explore's free counts: the same search, one entry per precinct.
    bulkAvailability: true,
    // None: its site's security check is passed by the person, for a check they started
    // (§12.41), so nothing checks in the background.
    watches: false,
    // Open Day plans: reminders before an Open Day, never a check at the release (§9.9).
    snipes: true,
    // Never: no hold, cart or booking on Stay Rottnest (terms review §9.2).
    holds: false,
    bookingImport: false,
    // The Open Day waiting room is the person's, in their own browser: WA Stay never enters it.
    accessGate: false,
    // No Stay Rottnest account: the checks are anonymous (§9.6).
    account: 'none',
  },
  limits: {
    // The stakeholder's minimum (decision T1), had watches run.
    minWatchIntervalMinutes: 30,
    // One request at a time, at least 60 s apart in the background (§9.3).
    maxConcurrentRequests: 1,
    minRequestIntervalMs: 60_000,
    // The precincts are a seed; nothing is fetched when the catalogue syncs.
    catalogTtlHours: 24,
  },
  // Site Sniper's only mode: a plan that reminds before the Open Day opening the stay. The
  // waiting room gives everyone in it before 8:30 a random place, so nothing is gained by
  // checking at the release, where RIA's defences are strongest (terms review §9.9).
  releaseModes: [
    {
      id: 'open_day',
      label: 'On its Open Day',
      description:
        "Stay Rottnest opens a whole month of stays at once, at 8:30 am on its Open Day. Site Sniper reminds you before then, so you're in the waiting room in time: you book on Stay Rottnest yourself.",
      usesAccessGate: false,
      remindOnly: true,
      reminders: [
        {
          daysBefore: 1,
          at: '18:00',
          title: 'Open Day tomorrow',
          body: "Stay Rottnest's waiting room opens at 6 am and bookings at 8:30 am, Perth time. Have your mobile for the passcode, your card and your plan ready.",
        },
        {
          daysBefore: 0,
          at: '06:00',
          title: 'The waiting room is open',
          body: "Everyone in Stay Rottnest's waiting room before 8:30 am gets a random place in the queue, so join when it suits you before then.",
        },
        {
          daysBefore: 0,
          at: '08:15',
          title: '15 minutes to Open Day',
          body: "Bookings open at 8:30 am. Join Stay Rottnest's waiting room now if you haven't: after 8:30 you join the back of the queue.",
        },
      ],
      checklist: [
        "Your choices in order: the room types and precincts you'd take, best first.",
        'Dates that can move a little, in case your first choice goes.',
        'Everyone in your party, within what the room type sleeps.',
        'Your Stay Rottnest profile, with your details up to date.',
        "Your own mobile, for the waiting room's passcode. Temporary or virtual numbers aren't accepted.",
        'A Visa or Mastercard.',
        'For a second unit in your name, a keyholder to nominate.',
        'Only what you need: everyone else in the queue is hoping too.',
      ],
    },
  ],
  // Clause 4's words and what they mean for the person, before the first request (terms review
  // §9.1). A change to what it says raises the version, so everyone reads it again.
  notice: {
    // 2: no watches, and Stay Rottnest's security check (§12.41), so everyone is asked again
    version: 2,
    title: 'Before WA Stay checks Stay Rottnest',
    body:
      "Stay Rottnest's booking terms (clause 4, Use of Automated Software) say bookings may not be made or assisted by automated software, including programs used for web scraping or rate shopping.\n\n" +
      'WA Stay checks Stay Rottnest for you when you ask it to, so a booking you make after one of its checks could count as assisted.',
    points: [
      'If the Rottnest Island Authority reasonably suspects a booking was made with the help of automated software, it may cancel the booking without a refund, and block your internet connection from its website.',
      'WA Stay only looks: it checks from your computer and your internet connection, only when you ask, and it never watches, holds, books or signs in for you. You book on Stay Rottnest yourself.',
      "Stay Rottnest may ask for its security check first. WA Stay opens Stay Rottnest's own page for you to pass it, and never passes it for you.",
      'It does not check on Open Day mornings, and stops for at least 12 hours if Stay Rottnest turns a check away.',
      "The risk is yours to take. If you'd rather not, book on Stay Rottnest's own website: WA Stay still shows its places and links to them.",
      'You can withdraw this in Settings, under Accounts, at any time, and WA Stay stops checking at once.',
    ],
    confirmLabel: 'I understand, and I want WA Stay to check Stay Rottnest for me',
  },
};
