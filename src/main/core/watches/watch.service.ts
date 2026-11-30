/**
 * Watches: recurring availability checks for a stay at one location of one provider.
 *
 * Every provider comes from the registry (`watches` capability), so a new provider needs no
 * change here. One check is one `availability.check`; full and partial matches come from
 * that one answer (`matching.ts`). Each check persists when the watch is next due
 * (`next-check.ts`); the scheduler's due-loop only reads it.
 *
 * Auto-hold (PQ4, architecture-notes §12.4): on a full match, a watch with `autoHold` places
 * one hold on the first matching unit through `provider.holds`, behind the same
 * one-booking-per-night guard as snipes, and stops. Payment stays a human step. It never
 * picks between stay types: a watch with no units named whose wanted units are of more than
 * one kind (`kindsAmbiguous`) notifies with a note instead. Nor does it hold while the
 * provider's holds are turning off (an experiment turned off, until the restart: §12.35), and
 * a watch cannot be set to hold then. `holds.create` runs at interactive priority (R18): a hold
 * is one booking attempt the person opted into, even inside a background check.
 *
 * Booking links (brief R6, R7; `booking-link.ts`): each alert carries the provider's booking
 * page for what it found (the first full match, or the longest partial run with its dates),
 * and every watch read (`get`, `list`, `watch:updated`) derives `bookingLink` the same way from
 * the stored units while the result is found or partly found for the stay's own nights. The
 * link is never stored.
 *
 * Split stays (`split-stays.ts`, opt-in with `allowSplitStay`): with nothing free on one unit,
 * a stay free every night by moving between units is `SPLIT_FOUND`, below found and above
 * partly found. Its alert says how to book it (the place's contact page, or each part's booking
 * page), never with a booking link to open, and a notify-only watch pauses after it as after a
 * partial alert. Auto-hold never acts on one. Every read derives `splitStays` from the stored
 * units, as `bookingLink`; they are never stored. Turning the option on or off is an edit of
 * what a check answers: a check in flight then keeps nothing, and turning it off forgets a
 * split-found check.
 *
 * `execute` never throws for a failed check (only `NOT_FOUND`); after its `signal` aborts it
 * writes nothing, except a hold the provider already placed.
 */

import {
  type AccountStatus,
  type ApiErrorCode,
  type SplitStay,
  type Watch,
  type WatchBookingLink,
  type WatchExecutionResult,
  type WatchHold,
  type WatchInput,
  type WatchListFilter,
  type WatchMatch,
  type WatchUpdate,
} from '@shared/types';
import type { EventSink } from '@shared/contracts/events';
import { WatchResult } from '@shared/types/common.types';
import type { ProviderManifest, StayFieldUse } from '@shared/types/provider.types';
import { toStayQuery, type StayInput } from '@shared/types/stay.types';
import { compareDates, eachNight, isCalendarDate, todayIn } from '@shared/utils/calendar-date';
import { cleanUnitKinds } from '@shared/utils/unit-kinds';
import type { WatchRepository } from '../../database/repositories';
import { noticePausedMessage } from '../../providers/notices';
import type { ProviderRegistry, ProviderWith } from '../../providers/registry';
import {
  isAbortError,
  isProviderBlock,
  ProviderCapabilityError,
  toApiError,
} from '../../providers/sdk/errors';
import { withRequestPriority } from '../../providers/sdk/pacing';
import type { HoldSuccess } from '../../providers/sdk/provider';
import { matchedStayLink } from '../booking-link';
import { splitStaysOf, withSplitStayLinks } from '../split-stays';
import { checkStayRules, STAY_RULE_ISSUES } from '../stay-rules';
import { AppError } from '../../utils/app-error';
import { logger } from '../../utils/logger';
import type { NightGuard } from '../holds/night-guard';
import type { NotificationService } from '../notifications/notification.service';
import { resolveStayParams } from '../stay-params';
import { fullMatches, kindsAmbiguous, longestRun, partialMatches, wantedUnits } from './matching';
import { effectiveIntervalMinutes, nextCheckAt } from './next-check';

const log = logger.child({ module: 'watches' });

/**
 * A check's answer, or failure, that was about the watch before an edit: nothing of it is
 * kept (a provider's block aside), and the watch is due again since the edit.
 */
export const WATCH_EDITED_DURING_CHECK =
  'The watch was changed while it was being checked. It checks again now.';

/**
 * What a check asks about: the place, the stay, the units, the stay types and the stay fields
 * a check uses (every one but a field only for holds or snipes, which turning automatic holds
 * on may fill in with its default), in a stable order. An edit to any of them makes the watch
 * due at once (`update`).
 */
function checkedKey(watch: Watch, manifest: Pick<ProviderManifest, 'stayFields'>): string {
  const notChecked = new Set(
    (manifest.stayFields ?? [])
      .filter((field) => !field.appliesTo.some((use) => use === 'watch' || use === 'availability'))
      .map((field) => field.key)
  );
  const params = Object.entries(watch.stayParams)
    .filter(([key]) => !notChecked.has(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([
    watch.location.externalId,
    watch.stay,
    watch.unitIds,
    watch.unitKinds,
    params,
  ]);
}

/** What a split alert adds for a watch that holds automatically: it holds whole stays only. */
export const SPLIT_STAY_NO_HOLD_NOTE = "WA Stay doesn't hold these automatically.";

/** Why an automatic hold was not placed at a place with more than one stay type. */
const MIXED_KINDS_NOTE =
  'Not held automatically: this place has more than one stay type. Choose one stay type or units to let WA Stay hold one.';

/** The provider a watch runs on: one with availability. */
export type WatchProvider = ProviderWith<'watches'>;

export type WatchNotifications = Pick<
  NotificationService,
  'notifyWatchFound' | 'notifyWatchPartialFound' | 'notifyWatchSplitFound' | 'notifyWatchHeld'
>;

/** Why a watch is paused when its provider can't run watches (§12.41). */
export function unwatchableMessage(manifest: Pick<ProviderManifest, 'shortName'>): string {
  return `WA Stay can't watch ${manifest.shortName}, so this watch is paused. Check dates on the place's page instead.`;
}

export interface WatchServiceDeps {
  watches: WatchRepository;
  providers: ProviderRegistry;
  notifications: WatchNotifications;
  nightGuard: NightGuard;
  /** `watch:updated` after every change. */
  events?: EventSink;
  /** The provider account's sign-in state (`provider_accounts.status` until V6). */
  accountState?: (providerId: string) => AccountStatus['state'];
  /**
   * The provider's holds are on through an experiment the person has turned off: they go when
   * WA Stay restarts, and until then no automatic hold is placed (default: never).
   */
  holdsTurningOff?: (providerId: string) => boolean;
  /**
   * Throws `NOTICE_REQUIRED` while the provider's notice is not accepted (`ProviderNotices`,
   * §12.37): a watch is then neither created nor activated, and a run asks nothing (default:
   * never throws).
   */
  assertNotice?: (providerId: string) => void;
  clock?: () => Date;
  /** For the jitter; returns [0, 1). */
  random?: () => number;
}

export interface WatchRunOptions {
  signal?: AbortSignal;
  /** A person asked for this run ("Check now"): it runs even when the watch is inactive. */
  manual?: boolean;
}

/** The stay fields that apply to a watch, and to its holds when it auto-holds. */
function stayFieldUses(autoHold: boolean): StayFieldUse[] {
  return autoHold ? ['watch', 'hold'] : ['watch'];
}

function needsAccountForHolds(requirement: string): boolean {
  return requirement === 'required' || requirement === 'required-for-holds';
}

/** Whether the stored units' nights are exactly the stay's nights. */
function coversStayNights(
  units: NonNullable<Watch['lastAvailability']>,
  stay: Watch['stay']
): boolean {
  if (!isCalendarDate(stay.arrival) || !isCalendarDate(stay.departure)) return false;
  const stayNights = eachNight(stay.arrival, stay.departure);
  const stored = new Set(units.flatMap((unit) => unit.nights.map((night) => night.date)));
  return stored.size === stayNights.length && stayNights.every((night) => stored.has(night));
}

export class WatchService {
  private readonly repo: WatchRepository;
  private readonly providers: ProviderRegistry;
  private readonly notifications: WatchNotifications;
  private readonly nightGuard: NightGuard;
  private readonly events?: EventSink;
  private readonly accountState: (providerId: string) => AccountStatus['state'];
  private readonly holdsTurningOff: (providerId: string) => boolean;
  private readonly assertNotice: (providerId: string) => void;
  private readonly clock: () => Date;
  private readonly random: () => number;

  constructor(deps: WatchServiceDeps) {
    this.repo = deps.watches;
    this.providers = deps.providers;
    this.notifications = deps.notifications;
    this.nightGuard = deps.nightGuard;
    this.events = deps.events;
    this.accountState = deps.accountState ?? (() => 'unknown');
    this.holdsTurningOff = deps.holdsTurningOff ?? (() => false);
    this.assertNotice = deps.assertNotice ?? (() => undefined);
    this.clock = deps.clock ?? (() => new Date());
    this.random = deps.random ?? Math.random;
  }

  /**
   * Creates a watch. Throws `ProviderCapabilityError` (`CAPABILITY`) when the provider has no
   * watches, or no holds for `autoHold`; `VALIDATION` on `autoHold` while its holds are turning
   * off (as a hold snipe is refused); `UnknownProviderError` for an unknown provider;
   * `NOTICE_REQUIRED` while the provider's notice is not accepted. The new watch is due at once.
   */
  async create(userId: number, input: WatchInput): Promise<Watch> {
    const provider = this.providers.require(input.providerId, 'watches');
    this.assertNotice(input.providerId);
    this.assertAutoHold(provider, input.autoHold);
    this.assertStay(provider, input.stay);
    this.assertStayRules(provider, {
      externalId: input.location.externalId,
      stay: input.stay,
      stayParams: input.stayParams,
      unitIds: input.unitIds,
      unitKinds: input.unitKinds,
    });
    const prepared: WatchInput = {
      ...input,
      unitKinds: cleanUnitKinds(input.unitKinds),
      stayParams: resolveStayParams(
        provider.manifest,
        stayFieldUses(input.autoHold === true),
        input.stayParams
      ),
    };
    const watch = this.repo.create(userId, prepared);
    this.repo.setNextCheckAt(watch.id, this.clock());
    return this.changed(watch.id);
  }

  async get(id: number): Promise<Watch | null> {
    const watch = this.repo.findById(id);
    return watch ? this.present(watch) : null;
  }

  async list(userId: number, filter: WatchListFilter = {}): Promise<Watch[]> {
    return this.repo.findByUserId(userId, filter).map((watch) => this.present(watch));
  }

  /**
   * Updates a watch. A change to what is checked (location, stay, units, stay types, stay
   * fields), to the interval or to whether split stays count makes it due at once, so its
   * result follows the edit.
   */
  async update(id: number, updates: WatchUpdate): Promise<Watch> {
    const watch = this.require(id);
    const provider = this.providers.require(watch.providerId, 'watches');
    const autoHold = updates.autoHold ?? watch.autoHold;
    // A watch that holds already may keep doing so (as a hold snipe keeps its action)
    if (updates.autoHold !== undefined) {
      this.assertAutoHold(provider, updates.autoHold, { turningOn: !watch.autoHold });
    }
    if (updates.stay) this.assertStay(provider, updates.stay);
    // What the provider's rules judge changed: the place, the stay, the units or the stay types
    if (
      updates.location !== undefined ||
      updates.stay !== undefined ||
      updates.unitIds !== undefined ||
      updates.unitKinds !== undefined
    ) {
      this.assertStayRules(provider, {
        externalId: (updates.location ?? watch.location).externalId,
        stay: updates.stay ?? watch.stay,
        stayParams: updates.stayParams ?? watch.stayParams,
        unitIds: updates.unitIds ?? watch.unitIds,
        unitKinds: updates.unitKinds ?? watch.unitKinds,
      });
    }
    const prepared: WatchUpdate = { ...updates };
    if (updates.unitKinds !== undefined) prepared.unitKinds = cleanUnitKinds(updates.unitKinds);
    if (updates.stayParams !== undefined || updates.autoHold !== undefined) {
      prepared.stayParams = resolveStayParams(
        provider.manifest,
        stayFieldUses(autoHold),
        updates.stayParams ?? watch.stayParams
      );
    }
    this.repo.update(id, prepared);
    // Another place: the stored check (result, units) was the old place's, and would give the
    // new one the old place's booking link, even while the watch is paused and not checked
    if (updates.location && updates.location.externalId !== watch.location.externalId) {
      this.repo.forgetLastCheck(id);
    }
    // Split stays turned off: a split-found check answered what the watch no longer asks, and
    // would keep showing it (a notify-only watch is paused after its alert)
    if (updates.allowSplitStay === false && watch.lastResult === WatchResult.SPLIT_FOUND) {
      this.repo.forgetLastCheck(id);
    }
    const reschedule =
      updates.location !== undefined ||
      updates.stay !== undefined ||
      updates.unitIds !== undefined ||
      updates.unitKinds !== undefined ||
      updates.stayParams !== undefined ||
      updates.checkIntervalMinutes !== undefined ||
      (updates.allowSplitStay !== undefined && updates.allowSplitStay !== watch.allowSplitStay);
    if (reschedule) this.repo.setNextCheckAt(id, this.clock());
    return this.changed(id);
  }

  /** Deletes a watch; `watch:updated` carries its last state once more. */
  async delete(id: number): Promise<boolean> {
    const last = this.repo.findById(id);
    const deleted = this.repo.deleteById(id);
    if (deleted && last) {
      this.events?.emit('watch:updated', this.present({ ...last, isActive: false }));
    }
    return deleted;
  }

  /**
   * Activates a watch, due at once. A watch whose auto-hold placed a hold, or whose hold was
   * paid for, is refused: it would hold the same nights again. So is one whose provider can't
   * run watches (`CAPABILITY`, §12.41), and one whose provider's notice is not accepted
   * (`NOTICE_REQUIRED`).
   */
  async activate(id: number): Promise<void> {
    const watch = this.require(id);
    if (watch.lastResult === WatchResult.HELD || watch.lastResult === WatchResult.BOOKED) {
      throw new AppError(
        'VALIDATION',
        watch.lastResult === WatchResult.HELD
          ? 'This watch already placed a hold; create a new watch to look again'
          : 'This watch is already booked; create a new watch to look again'
      );
    }
    const registered = this.providers.tryGet(watch.providerId);
    if (registered && registered.manifest.capabilities.watches !== true) {
      throw new AppError('CAPABILITY', unwatchableMessage(registered.manifest));
    }
    if (registered) this.assertNotice(watch.providerId);
    this.repo.activate(id, this.clock());
    this.changed(id);
  }

  async deactivate(id: number): Promise<void> {
    this.require(id);
    this.repo.deactivate(id);
    this.changed(id);
  }

  /** Active watches of these providers due at `now`, the longest overdue first. */
  findDue(now: Date, providerIds: readonly string[]): Watch[] {
    return this.repo.findDue(now, providerIds);
  }

  getActiveWatches(): Watch[] {
    return this.repo.findActive();
  }

  /** Moves when the watch is next due (the scheduler's startup stagger). */
  deferTo(id: number, at: Date): void {
    this.repo.setNextCheckAt(id, at);
  }

  /**
   * Pauses a watch whose provider can't run watches (§12.41), saying why: the scheduler never
   * runs it, so it should not look active.
   */
  pauseUnwatchable(id: number, manifest: Pick<ProviderManifest, 'shortName'>): void {
    this.repo.deactivate(id);
    this.repo.setLastError(id, unwatchableMessage(manifest));
    this.changed(id);
  }

  /** Marks a watch whose provider is not registered as in error (`UNKNOWN_PROVIDER`). */
  markUnknownProvider(id: number): void {
    this.repo.setLastResult(id, WatchResult.ERROR);
    this.changed(id);
  }

  /**
   * One check: availability, matches, notifications and (auto-hold) a hold. Persists the
   * result and when the watch is next due, and returns what it found. While the provider's
   * notice is not accepted it asks nothing: the run is recorded as paused (an error naming
   * the notice, `NOTICE_REQUIRED`), and the watch checks again at its next run once accepted.
   */
  async execute(watchId: number, options: WatchRunOptions = {}): Promise<WatchExecutionResult> {
    const { signal, manual = false } = options;
    const checkedAt = this.clock();
    const result = (extra: Partial<WatchExecutionResult>): WatchExecutionResult => ({
      watchId,
      success: false,
      found: false,
      matches: [],
      checkedAt,
      ...extra,
    });
    // Stopped (quit) before it started, possibly queued behind the provider's limit: it
    // reads nothing, since the database may be about to close.
    if (signal?.aborted) return result({ error: 'The check was stopped' });

    const watch = this.require(watchId);
    if (!watch.isActive && !manual) return result({ error: 'The watch is not active' });

    const registered = this.providers.tryGet(watch.providerId);
    if (
      !registered ||
      registered.manifest.capabilities.watches !== true ||
      !registered.availability
    ) {
      const errorCode: ApiErrorCode = registered ? 'CAPABILITY' : 'UNKNOWN_PROVIDER';
      log.warn(`Watch ${watchId}: ${errorCode} (${watch.providerId})`);
      const error = `${watch.providerId} cannot run watches`;
      this.recordFailure(watch, checkedAt, { limits: registered?.manifest.limits }, error);
      return result({ error, errorCode });
    }
    const provider = registered as WatchProvider;
    const { manifest } = provider;
    const nextCheck = (): Date =>
      nextCheckAt(
        checkedAt,
        effectiveIntervalMinutes(watch.checkIntervalMinutes, manifest),
        this.random
      );

    try {
      // A row whose dates could not be read as calendar dates is marked in error, not run
      const { arrival, departure } = watch.stay;
      if (!isCalendarDate(arrival) || !isCalendarDate(departure)) {
        throw new Error('The watch dates are not calendar dates (YYYY-MM-DD)');
      }

      // The stay has begun where the provider is: nothing left to watch
      if (compareDates(arrival, todayIn(manifest.timezone, checkedAt)) < 0) {
        this.repo.deactivate(watchId);
        this.emitChanged(watchId);
        return result({ expired: true, error: 'The arrival date has passed' });
      }

      // The person has not accepted the provider's notice (or withdrew it): nothing is asked
      if (!this.noticeAccepted(watch.providerId)) {
        const error = noticePausedMessage(manifest);
        log.info(`Watch ${watchId}: paused, the notice of ${watch.providerId} is not accepted`);
        this.repo.recordRun(watchId, {
          result: WatchResult.ERROR,
          found: false,
          checkedAt,
          nextCheckAt: nextCheck(),
          error,
        });
        this.emitChanged(watchId);
        return result({ error, errorCode: 'NOTICE_REQUIRED' });
      }

      // One request: every unit, night by night. Wanted units are picked here, by id, name
      // or an earlier id the provider recognises (`knownUnitIds` → `aliases`), or by kind.
      const availability = await provider.availability.check(
        watch.location.externalId,
        toStayQuery(watch.stay, watch.stayParams),
        { signal, ...(watch.unitIds.length > 0 ? { knownUnitIds: [...watch.unitIds] } : {}) }
      );
      if (signal?.aborted) return result({ error: 'The check was stopped' });
      // Edited while the provider answered (another place, stay, units, stay types or stay
      // fields, or split stays turned on or off): the answer is about what the watch was, so
      // nothing of it is kept or sent. The edit made the watch due at once, so the next check
      // asks about what it is now.
      if (this.editedSince(watch, manifest)) return result({ error: WATCH_EDITED_DURING_CHECK });

      const units = wantedUnits(watch, availability.units);
      const full = fullMatches(watch, units);
      // Found beats a split stay, which beats some nights: a split stay covers every night
      const split =
        full.length === 0 && watch.allowSplitStay
          ? splitStaysOf(units, arrival, departure, {
              maxPrice: watch.maxPrice,
              providerId: watch.providerId,
            })
          : [];
      const partial =
        full.length === 0 && split.length === 0 && watch.allowPartialMatch
          ? partialMatches(watch, units)
          : [];
      const matches = full.length > 0 ? full : partial;
      const resultType =
        full.length > 0
          ? WatchResult.FOUND
          : split.length > 0
            ? WatchResult.SPLIT_FOUND
            : partial.length > 0
              ? WatchResult.PARTIAL_FOUND
              : WatchResult.NOT_FOUND;
      const found = matches.length > 0 || split.length > 0;

      this.repo.recordRun(watchId, {
        result: resultType,
        found,
        checkedAt,
        nextCheckAt: nextCheck(),
        availability: units,
      });

      let hold: WatchHold | undefined;
      let splitStays: SplitStay[] | undefined;
      if (full.length > 0) {
        // The booking page for the unit an automatic hold takes, the first full match
        const link = matchedStayLink(provider, watch, full[0], units)?.url;
        const outcome = watch.autoHold
          ? await this.autoHold(watch, provider, full[0], kindsAmbiguous(watch, units), signal)
          : { note: undefined };
        hold = outcome.hold;
        // An automatic hold that was not placed says why (the run itself succeeded)
        if (!hold && outcome.note) this.repo.setLastError(watchId, outcome.note);
        if (hold) {
          await this.notifications.notifyWatchHeld(watch, hold, full[0], link);
        } else {
          if (signal?.aborted) return result({ error: 'The check was stopped' });
          await this.notifications.notifyWatchFound(watch, full, outcome.note, link);
          if (watch.notifyOnly) this.repo.deactivate(watchId);
        }
      } else if (split.length > 0) {
        // How to book each one; nothing is held, even for a watch that holds automatically
        splitStays = withSplitStayLinks(
          provider,
          watch.location.externalId,
          toStayQuery(watch.stay, watch.stayParams),
          split
        );
        await this.notifications.notifyWatchSplitFound(
          watch,
          splitStays,
          watch.autoHold ? SPLIT_STAY_NO_HOLD_NOTE : undefined
        );
        if (watch.notifyOnly) this.repo.deactivate(watchId);
      } else if (partial.length > 0) {
        // The run the alert names, with its own dates
        const run = longestRun(partial);
        const link = run ? matchedStayLink(provider, watch, run, units)?.url : undefined;
        await this.notifications.notifyWatchPartialFound(watch, partial, link);
        if (watch.notifyOnly) this.repo.deactivate(watchId);
      }

      this.emitChanged(watchId);
      return {
        watchId,
        success: true,
        found,
        matches,
        ...(hold ? { hold } : {}),
        ...(splitStays ? { splitStays } : {}),
        checkedAt,
      };
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        return result({ error: 'The check was stopped' });
      }
      // Edited while the provider answered: the failure was about what the watch was, so it
      // is not kept, and the watch (due again since the edit) checks what it is now. A block
      // (HTTP 403 or 429) is the provider's whatever was asked, so it is kept, and the next
      // check waits the watch's interval rather than asking again at once.
      if (!isProviderBlock(error) && this.editedSince(watch, manifest)) {
        return result({ error: WATCH_EDITED_DURING_CHECK });
      }
      const { code, message } = toApiError(error);
      // A provider behind its queue is an error for this run: watches never wait in a queue.
      log.warn(`Watch ${watchId} check failed: ${code} ${message}`);
      this.repo.recordRun(watchId, {
        result: WatchResult.ERROR,
        found: false,
        checkedAt,
        nextCheckAt: nextCheck(),
        error: message,
      });
      this.emitChanged(watchId);
      return result({ error: message, errorCode: code });
    }
  }

  // ---- internal helpers -------------------------------------------------------

  /**
   * Whether what a check asks about (`checkedKey`), or whether split stays count (which decides
   * what its answer is: a split alert, or none), has changed since `before` was read, or the
   * watch is gone.
   */
  private editedSince(before: Watch, manifest: Pick<ProviderManifest, 'stayFields'>): boolean {
    const now = this.repo.findById(before.id);
    return (
      !now ||
      checkedKey(now, manifest) !== checkedKey(before, manifest) ||
      now.allowSplitStay !== before.allowSplitStay
    );
  }

  private noticeAccepted(providerId: string): boolean {
    try {
      this.assertNotice(providerId);
      return true;
    } catch {
      return false;
    }
  }

  private require(id: number): Watch {
    const watch = this.repo.findById(id);
    if (!watch) throw new AppError('NOT_FOUND', 'Watch not found');
    return watch;
  }

  /**
   * Emits `watch:updated` with the stored watch, if it is still there: a check can finish
   * after its watch was deleted.
   */
  private emitChanged(id: number): void {
    const watch = this.repo.findById(id);
    if (watch) this.events?.emit('watch:updated', this.present(watch));
  }

  /** Emits `watch:updated` with the stored watch, and returns it. */
  private changed(id: number): Watch {
    const stored = this.repo.findById(id);
    if (!stored) throw new AppError('NOT_FOUND', 'Watch not found');
    const watch = this.present(stored);
    this.events?.emit('watch:updated', watch);
    return watch;
  }

  /**
   * The watch as the renderer gets it: with its booking link, or its split stays, when it has
   * them. A stored check that cannot be read (a malformed row) gives neither, never a failed
   * read.
   */
  private present(watch: Watch): Watch {
    let bookingLink: WatchBookingLink | undefined;
    let splitStays: SplitStay[] | undefined;
    try {
      bookingLink = this.bookingLinkOf(watch);
      splitStays = this.splitStaysOf(watch);
    } catch (error) {
      log.debug(
        `Watch ${watch.id}: no booking link or split stays, its last check could not be read (${error instanceof Error ? error.name : 'error'})`
      );
    }
    if (!bookingLink && !splitStays) return watch;
    return {
      ...watch,
      ...(bookingLink ? { bookingLink } : {}),
      ...(splitStays ? { splitStays } : {}),
    };
  }

  /**
   * The split stays the last check found, from its stored units, as the alert had them: only
   * for a split-found watch that still asks for them and whose stored nights are the stay's,
   * with their links while the provider is registered (quietly: this runs on every read). None
   * for any other result.
   */
  private splitStaysOf(watch: Watch): SplitStay[] | undefined {
    const { lastResult, lastAvailability } = watch;
    if (lastResult !== WatchResult.SPLIT_FOUND || !watch.allowSplitStay) return undefined;
    if (!lastAvailability || !coversStayNights(lastAvailability, watch.stay)) return undefined;
    const units = wantedUnits(watch, lastAvailability);
    const found = splitStaysOf(units, watch.stay.arrival, watch.stay.departure, {
      maxPrice: watch.maxPrice,
      quiet: true,
    });
    if (found.length === 0) return undefined;
    const provider = this.providers.tryGet(watch.providerId);
    if (!provider) return found;
    return withSplitStayLinks(
      provider,
      watch.location.externalId,
      toStayQuery(watch.stay, watch.stayParams),
      found,
      { quiet: true }
    );
  }

  /**
   * The booking link for what the last check found, from its stored units, as the alert had
   * it: for a found watch the first full match, for a partly found one the longest run. None
   * for any other result, for stored nights that are not the stay's (the stay was edited
   * since), or for a provider that is no longer registered.
   */
  private bookingLinkOf(watch: Watch): WatchBookingLink | undefined {
    const { lastResult, lastAvailability } = watch;
    if (lastResult !== WatchResult.FOUND && lastResult !== WatchResult.PARTIAL_FOUND) {
      return undefined;
    }
    if (!lastAvailability || !coversStayNights(lastAvailability, watch.stay)) return undefined;
    const provider = this.providers.tryGet(watch.providerId);
    if (!provider) return undefined;
    const units = wantedUnits(watch, lastAvailability);
    const match =
      lastResult === WatchResult.FOUND
        ? fullMatches(watch, units)[0]
        : longestRun(partialMatches(watch, units));
    // Quiet: this runs on every read; the alert already logged what it refused
    return match ? matchedStayLink(provider, watch, match, units, { quiet: true }) : undefined;
  }

  /**
   * `autoHold` needs the provider's holds (`CAPABILITY`). Turning it on (a new watch, or an
   * edit from off) also needs holds that are not turning off: `VALIDATION` on `autoHold` then,
   * as a new hold snipe is refused (`assertAction`), since the watch would hold nothing before
   * the restart.
   */
  private assertAutoHold(
    provider: WatchProvider,
    autoHold: boolean | undefined,
    { turningOn = true }: { turningOn?: boolean } = {}
  ): void {
    if (!autoHold) return;
    const { id, shortName, capabilities } = provider.manifest;
    if (capabilities.holds !== true) throw new ProviderCapabilityError(id, 'holds');
    if (turningOn && this.holdsTurningOff(id)) {
      throw new AppError(
        'VALIDATION',
        `Automatic holds on ${shortName} are turning off, so turn off the automatic hold`,
        { issues: ['autoHold'] }
      );
    }
  }

  /** Calendar dates, arrival today or later where the provider is, departure after arrival. */
  private assertStay(provider: WatchProvider, stay: StayInput): void {
    const { arrival, departure } = stay;
    if (!isCalendarDate(arrival) || !isCalendarDate(departure)) {
      throw new AppError('VALIDATION', 'Dates must be calendar dates (YYYY-MM-DD)', {
        issues: ['stay'],
      });
    }
    if (compareDates(arrival, todayIn(provider.manifest.timezone, this.clock())) < 0) {
      throw new AppError('VALIDATION', 'Arrival date must be today or in the future', {
        issues: ['stay.arrival'],
      });
    }
    if (compareDates(departure, arrival) <= 0) {
      throw new AppError('VALIDATION', 'Departure date must be after arrival date', {
        issues: ['stay.departure'],
      });
    }
  }

  /**
   * A stay the provider's published rules refuse (`stayRules`: too long, outside fixed peak
   * dates, a party too big…) is `VALIDATION` on the field to change, in the provider's words.
   * A provider without rules, or one that can't judge the stay, is not asked.
   */
  private assertStayRules(
    provider: WatchProvider,
    watch: {
      externalId: string;
      stay: StayInput;
      stayParams?: Watch['stayParams'];
      unitIds?: string[];
      unitKinds?: Watch['unitKinds'];
    }
  ): void {
    const { stay } = watch;
    const verdict = checkStayRules(provider, {
      externalId: watch.externalId,
      stay: {
        arrival: stay.arrival,
        departure: stay.departure,
        adults: stay.adults,
        children: stay.children ?? 0,
        infants: stay.infants ?? 0,
        concessions: stay.concessions ?? 0,
        params: watch.stayParams ?? {},
      },
      ...(watch.unitIds?.length ? { unitIds: [...watch.unitIds] } : {}),
      ...(watch.unitKinds?.length ? { unitKinds: [...watch.unitKinds] } : {}),
      now: this.clock(),
    });
    if (verdict && !verdict.ok) {
      throw new AppError('VALIDATION', verdict.reason, {
        issues: [STAY_RULE_ISSUES[verdict.field]],
      });
    }
  }

  /** A run that could not check (no such provider): an error, due again after the interval. */
  private recordFailure(
    watch: Watch,
    checkedAt: Date,
    manifest: Parameters<typeof effectiveIntervalMinutes>[1],
    error: string
  ): void {
    this.repo.recordRun(watch.id, {
      result: WatchResult.ERROR,
      found: false,
      error,
      checkedAt,
      nextCheckAt: nextCheckAt(
        checkedAt,
        effectiveIntervalMinutes(watch.checkIntervalMinutes, manifest),
        this.random
      ),
    });
    this.emitChanged(watch.id);
  }

  /**
   * Places the auto-hold on `match`'s unit, or says (as a sentence for the found notification)
   * why it did not. `mixedKinds`: the watch names no units and wants units of more than one
   * kind, so it holds nothing.
   */
  private async autoHold(
    watch: Watch,
    provider: WatchProvider,
    match: WatchMatch,
    mixedKinds: boolean,
    signal: AbortSignal | undefined
  ): Promise<{ hold?: WatchHold; note?: string }> {
    const { manifest } = provider;
    const signInNote = `Sign in to ${manifest.shortName} to enable automatic holds`;
    if (!provider.holds || manifest.capabilities.holds !== true) {
      return { note: `${manifest.shortName} cannot hold automatically` };
    }
    if (this.holdsTurningOff(watch.providerId)) {
      log.info(
        `Watch ${watch.id}: no automatic hold, holds on ${watch.providerId} are turning off`
      );
      return {
        note: `Automatic holds on ${manifest.shortName} are turning off. Restart WA Stay.`,
      };
    }
    if (mixedKinds) {
      log.info(`Watch ${watch.id}: no automatic hold, more than one stay type`);
      return { note: MIXED_KINDS_NOTE };
    }
    if (
      needsAccountForHolds(manifest.capabilities.account) &&
      this.accountState(watch.providerId) !== 'signed-in'
    ) {
      return { note: signInNote };
    }

    const reserved = this.nightGuard.tryReserve({
      providerId: watch.providerId,
      userId: watch.userId,
      arrival: watch.stay.arrival,
      departure: watch.stay.departure,
      owner: { kind: 'watch', id: watch.id },
    });
    if (!reserved.ok) {
      log.info(`Watch ${watch.id}: no automatic hold, ${reserved.reason}`);
      return {
        note: reserved.transient
          ? 'Not held automatically: another hold for these nights is being placed'
          : `Not held automatically: ${reserved.reason}`,
      };
    }

    const holds = provider.holds;
    try {
      // Interactive (R18): the hold goes ahead of the provider's background requests
      const hold = await withRequestPriority('interactive', () =>
        holds.create(
          {
            externalId: watch.location.externalId,
            unitId: match.unitId,
            stay: toStayQuery(watch.stay, watch.stayParams),
          },
          signal
        )
      );
      if (!hold.ok) {
        log.info(`Watch ${watch.id}: automatic hold refused (${hold.reason})`);
        return {
          note:
            hold.reason === 'auth-required'
              ? signInNote
              : `Automatic hold failed: ${hold.message || hold.reason}`,
        };
      }
      // A placed hold is recorded even when the run was stopped meanwhile: it exists now.
      const placed: WatchHold = this.toWatchHold(provider, hold, match);
      try {
        this.repo.markHeld(watch.id, {
          reference: placed.reference,
          expiresAt: hold.expiresAt,
          ...(placed.expiresEstimated ? { expiresEstimated: true } : {}),
          unitId: placed.unitId,
          paymentUrl: placed.paymentUrl,
        });
      } catch (error) {
        log.error(`Watch ${watch.id}: hold ${placed.reference} placed but not recorded`, error);
      }
      return { hold: placed };
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) throw error;
      const { message } = toApiError(error);
      return { note: `Automatic hold failed: ${message}` };
    } finally {
      reserved.reservation.release();
    }
  }

  private toWatchHold(provider: WatchProvider, hold: HoldSuccess, match: WatchMatch): WatchHold {
    return {
      reference: hold.reference,
      expiresAt: hold.expiresAt.toISOString(),
      ...(hold.expiresAtEstimated === true ? { expiresEstimated: true } : {}),
      unitId: hold.unitId ?? match.unitId,
      paymentUrl: provider.holds?.paymentUrl(hold) ?? provider.manifest.website,
    };
  }
}
