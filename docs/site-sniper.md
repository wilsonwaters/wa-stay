# Site Sniper

> **Coming soon.** Site Sniper works and can be used, but it is still being finished: the top
> navigation marks it **Soon** and its page shows a "coming soon" banner. Use it with care,
> and only for stays you will take.

Site Sniper catches a hard-to-get site **the moment it is released**. It prepares ahead of
time, joins the provider's queue when the release uses one, checks availability rapidly across
the release instant, and then does what the snipe is set to do:

- **Hold**: it places a temporary **hold** on the first matching site. You then pay for the
  hold on the provider's own payment page before it runs out.
- **Alert**: it sends a desktop alert (and an email, if set up) with a link to book on the
  provider's own site, and holds nothing, so book it before someone else does.
- **Plan** (Stay Rottnest's Open Days): it checks nothing. It reminds you before the release,
  with what to have ready, and you join the provider's queue and book yourself
  ([Open Day plans](#stay-rottnests-open-days-plans)).

Site Sniper never pays for you. A snipe holds when its provider can place holds, and alerts
otherwise; a provider that places no holds offers alerts only.

Three providers have Site Sniper. Stay Rottnest's are plans only. ParkStay WA's snipes hold by default (you can choose an alert
instead), and its hold lasts **30 minutes**. RAC Parks & Resorts' snipes alert: RAC's holds are
an experiment, off by default. With **Put stays in my RAC cart automatically** turned on
(Settings → Accounts, under Experimental on RAC's row, after a restart), an RAC snipe holds by
default too, by putting the stay in your RAC cart
([the auto-cart](watches-and-notifications.md#rac-the-auto-cart)).

## How ParkStay releases sites

The release modes come from the provider's manifest (`releaseModes`). ParkStay has three:

| Mode             | In the app               | What happens                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `daily_rollover` | **When new dates open**  | ParkStay takes bookings 180 days ahead. Each day one more arrival date opens at the campground's own release time, Perth time (Bungarra's is 2:00 am; until the app has read a campground's time it assumes midnight). Site Sniper works out the instant for your arrival date. Uses the DBCA queue. |
| `scheduled`      | **At a scheduled time**  | For campgrounds whose dates are released in blocks, such as those on the Ningaloo coast, at a time you set. The suggested default is the next first Tuesday of a month at 10:00 am AWST, but DBCA can change it, so check the published time. Uses the DBCA queue.                                   |
| `cancellation`   | **When someone cancels** | There is no waitlist; cancelled and lapsed holds reappear straight away. Site Sniper keeps checking (no faster than every 3 s) until a site frees up.                                                                                                                                                |

Joining the DBCA queue early gives no advantage: for scheduled releases DBCA re-allocates
queue places at random at the release time. WA Stay joins genuinely at the start of its
warm-up and keeps the session refreshed as ParkStay's own page does. It never fakes activity
to get around the queue's inactivity rules.

## How RAC releases dates

RAC has two modes. Both are timed: an RAC snipe starts at the release, checks every 10 seconds
at the fastest, for at most 30 minutes, and alerts you when the dates are free.

| Mode             | In the app                | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `daily_rollover` | **When these dates open** | RAC takes bookings 364 days ahead, and one more night opens at midnight Perth time each day, so your stay opens at midnight on the day its last night comes 364 days ahead. WA school holidays are held back and open on RAC's own release days, at each park's hour, Perth time: 7 am at Esperance and Margaret River, 8 am at Busselton, Karri Valley and Monkey Mia, 9 am at Cervantes and Exmouth. Site Sniper works out the later of the two for your stay. Cable Beach has no school-holiday release: outside its dry season only the 364-day window applies. |
| `scheduled`      | **At a time you set**     | For dates RAC releases on a day it announces, such as Cable Beach's dry-season dates (15 May to 15 October), which open on RAC's own monthly release days. Site Sniper checks from the time you set.                                                                                                                                                                                                                                                                                                                                                                |

- **Members' pre-sale.** RAC members can book school holidays 48 hours before everyone else, at
  the same hour (except Margaret River's dorms). With your RAC member number saved (Settings →
  Accounts), Site Sniper times a school-holiday snipe to the pre-sale; without one, to the
  public release. Saving, replacing or removing the number re-times RAC's waiting snipes.
- **When Site Sniper can't time it**, it says so and the snipe isn't created: school holidays
  RAC hasn't announced yet (from the last school day), dates beyond the release days WA Stay
  knows, or Cable Beach's dry season, whose release days WA Stay doesn't know. Set a watch, or
  choose **At a time you set** when you know the release. WA Stay learns new release days with
  an app update, and a waiting snipe picks them up when it is next armed.
- **Dates already open** can't be sniped: set a watch to hear about cancellations. A release
  counts as passed once your snipe's own **Keep trying for** has run out after it (so 20
  minutes after a release, a snipe that keeps trying for 15 is refused). A member whose
  pre-sale has passed that way is timed to the public release instead. RAC has no "When
  someone cancels" mode, as a watch covers it, every 15 minutes at most.

## Stay Rottnest's Open Days: plans

Stay Rottnest opens a whole month of stays at once, at 8:30 am Perth time on its Open Day (the
first Wednesday of each month, for stays eight months on), behind a waiting room that opens at 6 am and
gives everyone who joins before 8:30 a random place. Checking faster at the release would gain
nothing, and Stay Rottnest's terms don't allow bookings made or assisted by automated software,
so Site Sniper never checks Stay Rottnest. It has one mode there, **On its Open Day**, and a
snipe in it is a **plan**:

- **When:** Site Sniper works out your stay's Open Day from Stay Rottnest's own booking rules,
  without asking Stay Rottnest (the 5/3 rule included: five nights in an open month can take up
  to three of the next). The Release step says when it opens; dates already on sale, or a stay
  the rules don't allow, are refused before the plan is made, and the Stay step shows the rules,
  with dates they would take as buttons.
- **Reminders:** at 6 pm the day before ("Open Day tomorrow"), at 6 am when the waiting room
  opens, and at 8:15 am ("15 minutes to Open Day"), as desktop alerts and emails, while WA Stay
  is running. Plans for the same Open Day share each reminder. If WA Stay was closed, it sends
  only the latest one it missed, and nothing more than 30 minutes after 8:30.
- **Have ready:** your choices in order, dates that can move, the party within what a type
  sleeps, your Stay Rottnest profile, your own mobile for the waiting room's passcode, a Visa or
  Mastercard, a keyholder for a second unit, and only what you need.
- **Afterwards:** the plan reads **Reminders sent**, with **Check for cancellations**, which
  opens the place's page with the same stay (Stay Rottnest has no watches: WA Stay checks it only
  when you ask). Where a booking site has watches, it offers **Watch for cancellations** instead.
  A plan can't be armed again once its Open Day has passed.

A plan makes no attempts and has no timing or **Run now**; its card and page say its next
reminder. The place page's Site Sniper button reads **Set release reminders** for Stay Rottnest, for
dates not yet on sale.

## Creating a snipe

**Site Sniper → New snipe**, or **Snipe a site** on a place's page (which fills in the place
and dates). The flow has five steps:

1. **Booking site** (the provider): whose sites to snipe. Only providers with Site Sniper are
   listed; with one, it is chosen for you but still shown. A provider that places no holds says
   **Alerts only**.
2. **Location**: the place (a campground, a holiday park…).
3. **Your stay**: dates and guests, plus the provider's own fields (ParkStay: Camping with,
   Vehicles, Postcode), the **Stay type** at a place whose units are of more than one kind, and
   the sites you want (any site, or a few). A snipe that holds needs one stay type or a site at
   such a place: the Release step asks for it when **Hold it for me** is chosen, and an alert
   needs neither (the same chips and rules as a watch:
   [Stay types](watches-and-notifications.md#stay-types)). A warning says when the stay is
   shorter than the sites usually take.
4. **Release**: **When are the sites released?** (or cabins, rooms…: the place's units as
   it calls them). For a scheduled release, the release date
   and time (in the provider's time zone), which must be before your check-in day. **When the
   dates are free**: **Alert me** (a desktop alert and email with a link to book on the
   provider's site; nothing is held) or **Hold it for me** (a hold you pay for on the provider's
   page in WA Stay), where the provider places holds; ParkStay holds by default. For a provider
   without holds, or one whose holds are turning off (an experiment switched off, until WA Stay
   restarts), one line says the snipe alerts. **Advanced timing**: Start early (seconds, default
   120), Check every (seconds, default 1.5; never under 0.5, nor under the provider's own floor:
   10 for RAC), Keep trying for (minutes, default 15; a provider may set a limit for a release
   mode, `maxWindowMinutes`: the field says it, "Up to 30 minutes on {provider}", and refuses a
   longer window, and an older, longer one is cut to it; 30 for RAC), Most attempts (no limit by
   default). When the provider cannot time the stay in the mode chosen (dates already open, a
   release it has not announced), creating the snipe is refused, and the mode's card and the
   Review say why instead of the preview.
5. **Review**: the summary, the queue use, what happens when the dates are free, a name and
   notes, and **Book responsibly**. For a snipe that holds, with an optional account (ParkStay)
   it suggests connecting before the release so checkout is quicker; for a provider whose holds
   need an account, the snipe is created paused until you connect. An alert needs no account.

## What a snipe does

| Status                        | Meaning                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Armed                         | Scheduled; a timer is set for the release.                                                                                                                                                        |
| Waiting for release           | Counting down to the release, less the early start.                                                                                                                                               |
| Queueing                      | Joining or holding the provider's queue.                                                                                                                                                          |
| Sniping                       | Checking availability every few seconds across the release.                                                                                                                                       |
| Held                          | A site is held for you: pay before the countdown ends.                                                                                                                                            |
| Alert sent                    | The dates were free and you were alerted with a link to book on the provider's site. Nothing is held. It can be started again.                                                                    |
| Booked                        | The payment was confirmed; the booking is under Bookings.                                                                                                                                         |
| Failed, Expired, Hold expired | It ended: no site within the window or attempts, the arrival date passed, the hold ran out unpaid, or the provider turned the check away. A snipe you stop is disabled, and can be started again. |

- Each snipe has its own timer chain (`src/main/scheduler/snipe-runner.ts`), re-armed after
  the computer sleeps. A check starts only when the previous one has finished.
- **One booking per night.** Before asking for a hold, the snipe reserves the stay's nights.
  A night already held or booked by another snipe or by a watch's automatic hold stops it with
  a clear message (`core/holds/night-guard.ts`). An alert holds nothing, so it reserves no
  night.
- **Which unit.** The first fully available unit of those you chose, or, with none chosen, of
  the stay types you chose (campsites, cabins and villas, rooms, dorms or glamping; none: any
  kind; a unit the provider gives no kind counts as "other"), and only in a stay the
  provider's stay rules allow (its minimum nights, and the days it takes arrivals and
  departures), even when the provider says the unit is free. A snipe never holds "any unit"
  across stay types: with no units chosen, once one of its candidates comes free and they,
  booked or free, are of more than one kind, it holds nothing, reserves no night and alerts you
  instead (**Alert sent**), with the note "The units this snipe could hold are of more than one
  stay type: choose one stay type or units for it." The flow asks for one stay type or units at
  a place it knows is mixed, so this happens only when the flow could not load the place's
  units, or they changed after the snipe was made. A snipe set to hold whose provider no longer
  places holds alerts too, with a note saying so. A stay free every night only by moving
  between units ([a split stay](watches-and-notifications.md#split-stays)) is never taken: a
  snipe waits for one unit free for the whole stay.
- **A provider that turns it away.** If the provider answers a check or a hold with HTTP 403 or
  429 (a block, a challenge or "too many requests"), the snipe stops at once and ends **Failed**
  with "{provider} refused the check (HTTP {status}). Site Sniper stopped and won't try again by
  itself." Nothing retries it; start it again later if you want.
- **Run now** runs one attempt immediately (only while the snipe is running).
- **WA Stay must be running**, and the computer awake, at the release.

## When a snipe alerts

You get a desktop notification, "A site is free at Bungarra" (or a cabin, a spot…: the place's
units as it calls them), and an email if set up. Clicking the notification opens the snipe in
WA Stay and the provider's booking page, filled in with your stay, in your browser; the email has
a **Book on {provider}** link to the same public page, so you can book from your phone. The
link is only ever a page on the provider's own site, never a cart. Nothing is held, so book it
before someone else does. The snipe keeps what was free and when: its page shows "<site> was
free", when the alert came, the stay and any note, with **Book on {provider}** (it opens in your
browser) and **Arm again**; its card in the list shows when the alert was sent, the site and the
link.

## When a site is held

You get a desktop notification (and an email, if set up), and the snipe shows "<site> is held
for you · Held until 10:42 am AWST · 23:10 left", with **Pay now** (the same panel as a watch's
automatic hold). Clicking the notification opens the snipe in WA Stay. The email says the hold is
in WA Stay on the computer that placed it, and also gives the provider's public booking page,
for when you are away from that computer.

1. **Pay now** opens the provider's payment page in its own window, on the same session that
   holds the site. If the DBCA queue is active, the app first waits (at most a minute) to get
   through it.
2. ParkStay may ask you to sign in there. Signing in is optional for holds: the basket stays
   in the session.
3. Pay on ParkStay's pages. WA Stay never sees card details.
4. When ParkStay shows the confirmation for **this** hold (its `/success/` page with the
   hold's own hash and booking number), the snipe becomes **Booked** and the booking appears
   under Bookings. Any other page records nothing.

If the hold runs out unpaid, ParkStay releases the site and the snipe shows Hold expired.

A provider that can let a hold go early adds **Let it go** beside **Pay now**: after "Let this
hold go?", the provider lets it go and the snipe ends with why: **Hold let go** ("You let it
go."), or **Hold ended** ("{provider} no longer holds it. If you paid, look for {provider}'s
confirmation email."), freeing its nights for another hold. Such a provider may also let the
hold go when its payment window closes without a confirmed payment; it checks its own side first,
so a paid stay is never let go. Deleting a held snipe lets its hold go first. When the provider
can only guess how long its hold lasts, the panel and the alert say "about". ParkStay does none
of this: its hold runs out on its own. RAC's auto-cart (an experiment, off by default) does all
of it: **Pay now** opens RAC's cart page, where you check out yourself, its hold lasts as long as
RAC's cart says (else about 10 minutes), and no RAC stay is ever marked **Booked**: look for
RAC's confirmation email.

## Book responsibly

Site Sniper works within each provider's terms, and you must too.

**ParkStay (DBCA):**

- **One account per person.** Use only your own ParkStay account.
- **One booking per night.** Never hold more than one booking for the same night.
- **Genuine intent.** Only snipe stays you will use. Speculative booking is exactly what DBCA's
  high-demand rules exist to stop.
- **Bookings in the name of someone staying**, whose identity can be checked on arrival.
- **No booking for others, no transfer or resale.**

DBCA may cancel bookings and bar people who break its terms. Site Sniper stops at a hold on
your own session for your own stay and leaves payment to you: it is a fast, prepared person,
not a fleet of bots.

**RAC Parks & Resorts:**

- **Your own member number only**, for a stay you will take, booked in the name on your RAC
  card. RAC checks it at checkout, and on arrival.
- **At most two bookings per period** with a member number: your own, and one for your guests
  with the same arrival date and length.
- **Gently.** An RAC snipe checks every 10 seconds at most, for at most 30 minutes; if RAC turns
  a check away, the snipe stops and WA Stay asks RAC nothing more for a while.
- **No booking for others, no transfer or resale.**

RAC may cancel a booking it believes disrupts its parks or guests.
[RAC's terms as WA Stay follows them](providers/rac/README.md#racs-terms).

## For developers

- Generic orchestration: `src/main/core/snipes/snipe.service.ts`; timers:
  `src/main/scheduler/snipe-runner.ts`; payment, and letting a hold go (`snipes.releaseHold`,
  `holds.release`, [Letting a hold go](providers/adding-a-provider.md#letting-a-hold-go)):
  `src/main/core/holds/hold-payment.service.ts`.
- ParkStay's release rules, holds and queue: `src/main/providers/parkstay/` (`release-policy.ts`,
  `holds.ts`, `queue/`), described in [ParkStay endpoints](providers/parkstay/endpoints.md).
- RAC's release rules: `src/main/providers/rac/release-policy.ts`, and its school-holiday release
  days in `release-calendar.ts`, kept current by hand
  ([RAC's release calendar](providers/rac/release-calendar.md)). The policy sends no request;
  `availability.check` uses it for `release.opensAt`.
- A new provider gets Site Sniper by declaring `snipes`, release modes and a release policy
  ([Adding a provider](providers/adding-a-provider.md#release-policy)); its snipes alert. With
  `holds` too, they can hold. A snipe's `action` (`alert` or `hold`), its `alert` and the
  ALERTED status are in architecture-notes §12.35.
- A release mode with `remindOnly` makes plans (`action: 'remind'`): its `reminders` and
  `checklist` are in the manifest ([Release modes](providers/adding-a-provider.md#release-modes)),
  the times come from `src/shared/utils/release-reminders.ts`, the runner sends them
  (`prepareReminders` in `snipe-runner.ts`), and a plan ends REMINDED (architecture-notes
  §12.39). Stay Rottnest's: `src/main/providers/rottnest/release-policy.ts` and its manifest.
- No test or agent run places a real hold (architecture-notes §12.33); holds are tested with
  fixtures and seeded rows.
