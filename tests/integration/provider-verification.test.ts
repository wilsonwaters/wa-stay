/**
 * Security checks over IPC (architecture-notes §12.41), through the real container and handlers
 * with a fake provider whose site asks for one:
 * - a place's check its site turned away answers `VERIFICATION_REQUIRED` in the provider's own
 *   words, and Explore's bulk search lists the provider as `verification`;
 * - `providers.verify` refuses what it can't open: `NOTICE_REQUIRED` before the notice,
 *   `CAPABILITY` for a provider whose site asks for none, `UNKNOWN_PROVIDER`, `VALIDATION`.
 * The window itself is `ProviderVerifications`' (`tests/unit/providers/verification.test.ts`).
 */

import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createContainer, type AppContainer } from '@main/app/container';
import { openDatabase } from '@main/database/connection';
import { registerIpcHandlers } from '@main/ipc';
import { parkstayFactory } from '@main/providers/parkstay';
import { VerificationRequiredError } from '@main/providers/sdk/errors';
import type { APIResponse } from '@shared/types';
import type { CatalogAvailabilityResult } from '@shared/types/catalog.types';
import type { ProviderNotice } from '@shared/types/provider.types';
import { containerSecrets } from '@tests/utils/fake-safe-storage';
import { createFakeProvider, type FakeProvider } from '@tests/utils/fake-provider';
import { FakeIpcMain, fakeEvent, TEST_LOGS_DIR } from '@tests/utils/ipc-harness';

jest.mock('electron', () => jest.requireActual('@tests/utils/electron-mocks').electron());
jest.mock('electron-updater', () =>
  jest.requireActual('@tests/utils/electron-mocks').electronUpdater()
);
jest.mock('node-machine-id', () => ({ machineIdSync: () => 'test-machine-id' }));

const { autoUpdater } = jest.requireMock('electron-updater') as { autoUpdater: EventEmitter };

const NOTICE: ProviderNotice = {
  version: 1,
  title: 'Before WA Stay checks CheckStay',
  body: "CheckStay's terms say bookings may not be assisted by automated software.",
  points: ['The risk is yours.'],
  confirmLabel: 'I understand',
};
const STAY = { arrival: '2027-03-01', departure: '2027-03-03', adults: 2 };
const ASKS = 'CheckStay asks for its security check.';

describe('security checks over IPC', () => {
  let dir: string;
  let container: AppContainer | undefined;
  let ipc: FakeIpcMain;
  let fake: FakeProvider;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-stay-verification-'));
    fake = createFakeProvider({
      id: 'checkstay',
      shortName: 'CheckStay',
      notice: NOTICE,
      // A notice: no account and no queue; a security check: no watches (CONSISTENCY_RULES)
      capabilities: { account: 'none', accessGate: false, watches: false, snipes: false },
      availability: { '1': { u1: 'available' } },
    });
    (fake as { verification?: object }).verification = {
      origins: ['https://bookings.checkstay.example'],
      url: () => 'https://bookings.checkstay.example/search',
      verified: async () => undefined,
    };
    const turnedAway = () =>
      Promise.reject(
        new VerificationRequiredError({
          providerId: 'checkstay',
          url: 'https://bookings.checkstay.example/search',
          message: ASKS,
        })
      );
    fake.availability!.check = turnedAway;
    fake.availability!.search = turnedAway;
    container = createContainer({
      db: openDatabase(path.join(dir, 'wa-stay.db')),
      logsDir: TEST_LOGS_DIR,
      ...containerSecrets(),
      providerFactories: [fake.factory, parkstayFactory],
    });
    container.profile.ensureLocalProfile();
    ipc = new FakeIpcMain();
    registerIpcHandlers(container, { isTrustedSender: () => true, ipc });
  });

  afterEach(async () => {
    await container?.dispose();
    container = undefined;
    autoUpdater.removeAllListeners();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const call = <T = unknown>(channel: string, payload?: unknown): Promise<APIResponse<T>> =>
    ipc.invoke(channel, fakeEvent(), payload) as Promise<APIResponse<T>>;
  const accept = () => call('providers:accept-notice', { providerId: 'checkstay', version: 1 });

  it("answers a turned-away check with VERIFICATION_REQUIRED, and Explore's search lists verification", async () => {
    expect((await accept()).success).toBe(true);
    expect(await call('catalog:check-location', { key: 'checkstay:1', stay: STAY })).toEqual({
      success: false,
      code: 'VERIFICATION_REQUIRED',
      error: ASKS,
    });
    const bulk = await call<CatalogAvailabilityResult>('catalog:availability', {
      stay: STAY,
      providerIds: ['checkstay'],
    });
    expect(bulk.data?.errors).toEqual([
      { providerId: 'checkstay', code: 'verification', message: ASKS },
    ]);
  });

  it("refuses to open what it can't: before the notice, without a check, unknown, malformed", async () => {
    expect(await call('providers:verify', { providerId: 'checkstay', stay: STAY })).toMatchObject({
      success: false,
      code: 'NOTICE_REQUIRED',
    });
    expect(await call('providers:verify', { providerId: 'parkstay' })).toMatchObject({
      success: false,
      code: 'CAPABILITY',
    });
    expect(await call('providers:verify', { providerId: 'nowhere' })).toMatchObject({
      success: false,
      code: 'UNKNOWN_PROVIDER',
    });
    expect(await call('providers:verify', { providerId: 'checkstay', stay: {} })).toMatchObject({
      success: false,
      code: 'VALIDATION',
    });
  });
});
