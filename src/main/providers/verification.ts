/**
 * Security checks (architecture-notes §12.41): a provider whose site asks for a check a person
 * passes in a browser (a Cloudflare challenge) declares `verification`. A check the person
 * started that its site turned away throws `VerificationRequiredError`, and the renderer offers
 * to open this window (`providers.verify`); nothing opens it by itself.
 *
 * - **The window** is a provider window of kind `verification` (`ProviderWindows`): the
 *   provider's own page for what the person was checking, on the provider's session partition,
 *   whose cookies its HTTP client sends. WA Stay never answers the check: the person does, in
 *   the provider's page, and no script of ours runs there.
 * - **Passed** means a top-level page on the module's origins finished loading with a 2xx
 *   status: a security check answers with a 403 or 503 page of its own until it is passed.
 *   After `VERIFY_SETTLE_MS` (for the page's own scripts) the provider's `verified()` runs, the
 *   window closes, and the answer is `{ verified: true }`, so the renderer asks its check again.
 *   A window the person closes before that answers `{ verified: false }`, and a first page that
 *   fails or leaves the allow-list rejects with the window's `ProviderError`.
 * - **One window per provider:** a second call while one is open focuses it and shares its
 *   answer.
 * - **The notice comes first** (`NOTICE_REQUIRED`): the window loads the provider's page, which
 *   is sending it something.
 */

import type { ProviderVerificationResult } from '@shared/contracts/providers';
import type { ProviderId, StayQuery } from '@shared/types/provider.types';
import type { ProviderWindowHandle, ProviderWindowOpener } from '../core/accounts/ports';
import type { ProviderRegistry } from './registry';
import type { ProviderLogger } from './sdk/context';
import { ProviderCapabilityError } from './sdk/errors';
import { describeUrl, matchesOrigin } from './sdk/url-patterns';

/** How long a passed check's page is left open for its own scripts before the window closes. */
export const VERIFY_SETTLE_MS = 2000;

export interface ProviderVerificationsDeps {
  /** Where the providers are registered: their `verification` modules. */
  providers: Pick<ProviderRegistry, 'get'>;
  /** Opens the window (`ProviderWindows`). */
  windows: Pick<ProviderWindowOpener, 'open'>;
  /** Throws `NOTICE_REQUIRED` while the provider's notice is not accepted. */
  assertNotice: (providerId: ProviderId) => void;
  logger: ProviderLogger;
  timings?: { settleMs?: number };
}

interface OpenCheck {
  window: ProviderWindowHandle;
  answer: Promise<ProviderVerificationResult>;
}

export class ProviderVerifications {
  private readonly checks = new Map<ProviderId, OpenCheck>();
  private readonly settleMs: number;

  constructor(private readonly deps: ProviderVerificationsDeps) {
    this.settleMs = deps.timings?.settleMs ?? VERIFY_SETTLE_MS;
  }

  /**
   * Opens the provider's security check in a window, or focuses the one open, and answers once
   * the person has passed it or closed the window. `UNKNOWN_PROVIDER`; `CAPABILITY` for a
   * provider without `verification`; `NOTICE_REQUIRED`.
   */
  async verify(providerId: ProviderId, stay?: StayQuery): Promise<ProviderVerificationResult> {
    const provider = this.deps.providers.get(providerId);
    const verification = provider.verification;
    if (!verification) throw new ProviderCapabilityError(providerId, 'verification');
    this.deps.assertNotice(providerId);

    const open = this.checks.get(providerId);
    if (open && !open.window.isClosed()) {
      open.window.focus();
      return open.answer;
    }

    const window = this.deps.windows.open({
      providerId,
      providerName: provider.manifest.shortName,
      kind: 'verification',
      url: verification.url(stay),
      allowedOrigins: verification.origins,
      openBlockedExternally: true,
    });
    const answer = new Promise<ProviderVerificationResult>((resolve, reject) => {
      let passed = false;
      let settled = false;
      const done = (finish: () => void): void => {
        if (settled) return;
        settled = true;
        stopListening();
        if (this.checks.get(providerId)?.window === window) this.checks.delete(providerId);
        finish();
      };
      const stopListening = window.onLoaded((page) => {
        if (passed || page.httpStatus < 200 || page.httpStatus >= 300) return;
        if (!matchesOrigin(page.url, verification.origins)) return;
        passed = true;
        this.deps.logger.info(`Security check passed in its window on ${describeUrl(page.url)}`);
        const timer = setTimeout(() => {
          verification.verified().then(
            () => done(() => resolve({ providerId, verified: true })),
            (error: unknown) => done(() => reject(error))
          );
          window.close();
        }, this.settleMs);
        timer.unref?.();
      });
      window.onClosed((failure) => {
        // Passed already: the settle timer answers, whenever the window closes
        if (passed) return;
        if (failure) {
          done(() => reject(failure));
          return;
        }
        this.deps.logger.info('Security check window closed before the check was passed');
        done(() => resolve({ providerId, verified: false }));
      });
    });
    this.checks.set(providerId, { window, answer });
    return answer;
  }
}
