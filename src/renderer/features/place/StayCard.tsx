import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { BellRing, CalendarClock } from 'lucide-react';
import { CopyCredentialButton } from '../../components/accounts/CopyCredentialButton';
import { ExternalLink } from '../../components/ExternalLink';
import {
  Badge,
  Button,
  Card,
  DateRangeField,
  GuestsField,
  Notice,
  Skeleton,
  Spinner,
  VisuallyHidden,
  type DateRange,
  type Guests,
} from '../../components/ui';
import { buttonClassName } from '../../components/ui/Button';
import { InfoLink, MoreInformationLink } from './PlaceSections';
import type { UnitNoun } from '../../components/nightGridModel';
import {
  noticeNeededMessage,
  rateLimitedMessage,
  verificationNeededMessage,
  type CheckFailure,
  type PlaceLinks,
} from './placeModel';

/** The longest stay the dates allow (EQ6), as on Explore. */
export const MAX_NIGHTS = 30;

export type CheckAbility =
  | { kind: 'loading' }
  | { kind: 'available' }
  /** Why the dates cannot be checked here, in a sentence. */
  | { kind: 'unavailable'; message: string; showInfoLink?: boolean };

export interface StayCardProps {
  /** The place's provider: a saved member number of its gets "Copy …" beside Book. */
  providerId: string;
  shortName: string;
  dates: DateRange;
  guests: Guests | undefined;
  onDatesChange: (dates: DateRange) => void;
  onGuestsChange: (guests: Guests) => void;
  /** The earliest arrival: today, in the provider's time zone. */
  minDate: string;
  datesError?: string;
  ability: CheckAbility;
  onCheck: () => void;
  checking: boolean;
  /** The check has taken more than 10 s. */
  slow: boolean;
  /** The results on the page are for the dates in the card. */
  checked: boolean;
  failure: CheckFailure | null;
  onRetry: () => void;
  /** Opens the provider's notice, for a check it held back (`failure` is `notice`). */
  onReadNotice?: () => void;
  /**
   * Opens the provider's security check in a window, for a check it held back (`failure` is
   * `verification`); the check is asked again once the person passed it.
   */
  onVerify?: () => void;
  /** The security check's window is open. */
  verifying?: boolean;
  /** The security check's window could not be opened. */
  verifyFailed?: boolean;
  /** What the provider's booking rules say about the dates, when it has rules. */
  rules?: ReactNode;
  links: PlaceLinks;
  /** The create-flow hand-offs, when the provider offers them. */
  watchHref?: string;
  snipeHref?: string;
  /**
   * Site Sniper only plans for releases here (every release mode only reminds, §12.39): the
   * hand-off reads "Set release reminders", not "Snipe a site".
   */
  snipeRemindsOnly?: boolean;
  /** What the place's units are called: "Snipe a site". */
  unitNoun: UnitNoun;
}

function FailureNotice({
  failure,
  shortName,
  onRetry,
  onReadNotice,
  onVerify,
  verifying,
  verifyFailed,
}: {
  failure: CheckFailure;
  shortName: string;
  onRetry: () => void;
  onReadNotice?: () => void;
  onVerify?: () => void;
  verifying?: boolean;
  verifyFailed?: boolean;
}) {
  if (failure === 'verification') {
    return (
      <Notice
        tone="info"
        actions={
          onVerify && (
            <Button variant="secondary" size="sm" onClick={onVerify} disabled={verifying}>
              {verifying ? 'Security check open' : 'Open security check'}
            </Button>
          )
        }
      >
        {verificationNeededMessage(shortName)}
        {verifyFailed && ` Couldn't open ${shortName}'s security check. Try again.`}
      </Notice>
    );
  }
  if (failure === 'notice') {
    return (
      <Notice
        tone="info"
        actions={
          onReadNotice && (
            <Button variant="secondary" size="sm" onClick={onReadNotice}>
              Read the notice
            </Button>
          )
        }
      >
        {noticeNeededMessage(shortName)}
      </Notice>
    );
  }
  if (failure === 'access-gate') {
    return (
      <Notice tone="warning">
        {shortName} has a waiting queue right now. Try again in a few minutes.
      </Notice>
    );
  }
  if (failure === 'rate-limit') {
    return <Notice tone="warning">{rateLimitedMessage(shortName)}</Notice>;
  }
  return (
    <Notice
      tone="danger"
      title="Couldn't check availability"
      actions={
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}

/**
 * "Check your dates": the stay (dates and guests, kept in the page's address), Check
 * availability, and the ways on from here: book on the provider's site, watch, snipe, or read
 * more there. One coral action at a time (design-language.md, principle 2): Check until the
 * dates are checked, then Book. A detail the person saved for the provider that its checkout
 * asks for (an RAC member number) gets "Copy {label}" right after Book.
 */
export function StayCard({
  providerId,
  shortName,
  dates,
  guests,
  onDatesChange,
  onGuestsChange,
  minDate,
  datesError,
  ability,
  onCheck,
  checking,
  slow,
  checked,
  failure,
  onRetry,
  onReadNotice,
  onVerify,
  verifying,
  verifyFailed,
  rules,
  links,
  watchHref,
  snipeHref,
  snipeRemindsOnly = false,
  unitNoun,
}: StayCardProps) {
  const snipeLabel = snipeRemindsOnly ? 'Set release reminders' : `Snipe a ${unitNoun.one}`;
  const headingId = useId();
  const bookIsNext = checked || ability.kind === 'unavailable';
  const extraLinks: ReactNode[] = [];
  if (links.view) {
    extraLinks.push(
      <ExternalLink key="view" href={links.view}>
        View on {shortName}
      </ExternalLink>
    );
  }
  if (links.info) {
    extraLinks.push(<MoreInformationLink key="info" info={links.info} />);
  }
  if (links.visit) {
    extraLinks.push(
      <ExternalLink key="visit" href={links.visit}>
        Visit {shortName}
      </ExternalLink>
    );
  }

  return (
    <Card as="section" aria-labelledby={headingId} padding="lg" className="flex flex-col gap-5">
      <h2 id={headingId} className="text-lg font-semibold text-fg">
        Check your dates
      </h2>
      <div className="flex flex-col gap-4">
        <DateRangeField
          label="Dates"
          value={dates}
          onChange={onDatesChange}
          minDate={minDate}
          maxNights={MAX_NIGHTS}
          error={datesError}
        />
        <GuestsField label="Guests" value={guests} onChange={onGuestsChange} />
      </div>

      {rules}

      {ability.kind === 'loading' && <Skeleton className="h-10 w-full" />}
      {ability.kind === 'available' && (
        <Button
          variant={checked ? 'secondary' : 'primary'}
          fullWidth
          loading={checking}
          onClick={onCheck}
        >
          Check availability
        </Button>
      )}
      {ability.kind === 'unavailable' && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-fg-secondary">{ability.message}</p>
          {ability.showInfoLink && <InfoLink links={links} shortName={shortName} />}
        </div>
      )}

      {checking && slow && (
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <Spinner size="sm" label={`Still checking ${shortName}`} />
          <span aria-hidden="true">Still checking {shortName}…</span>
        </p>
      )}
      {!checking && failure && (
        <FailureNotice
          failure={failure}
          shortName={shortName}
          onRetry={onRetry}
          onReadNotice={onReadNotice}
          onVerify={onVerify}
          verifying={verifying}
          verifyFailed={verifyFailed}
        />
      )}

      {(links.book || watchHref || snipeHref) && (
        <div className="flex flex-col gap-3">
          {links.book && (
            <ExternalLink
              href={links.book}
              variant={bookIsNext ? 'primary' : 'secondary'}
              fullWidth
            >
              Book on {shortName}
            </ExternalLink>
          )}
          {links.book && <CopyCredentialButton providerId={providerId} fullWidth />}
          {watchHref && (
            <Link
              to={watchHref}
              className={buttonClassName({ variant: 'secondary', fullWidth: true })}
            >
              <BellRing size={18} aria-hidden="true" />
              Watch for availability
            </Link>
          )}
          {snipeHref && (
            <Link
              to={snipeHref}
              className={buttonClassName({ variant: 'secondary', fullWidth: true })}
            >
              <CalendarClock size={18} aria-hidden="true" />
              {/* The name comes whole from the hidden text: "Snipe a cabin, coming soon". */}
              <span aria-hidden="true">{snipeLabel}</span>
              <span aria-hidden="true">
                <Badge tone="sun">Soon</Badge>
              </span>
              <VisuallyHidden>{snipeLabel}, coming soon</VisuallyHidden>
            </Link>
          )}
        </div>
      )}

      {extraLinks.length > 0 && (
        <ul role="list" className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
          {extraLinks.map((link, i) => (
            <li key={i}>{link}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}
