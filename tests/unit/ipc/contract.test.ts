/**
 * Contract parity: every contract method has exactly one registered handler, every
 * registered channel is in the contract, channel names follow `<namespace>:<kebab-method>`,
 * and no request schema accepts a `userId`.
 */

import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { contract, CHANNELS, EVENT_NAMES } from '@shared/contracts';
import { DEFAULT_WATCH_INTERVAL, WATCH_INTERVAL_OPTIONS } from '@shared/contracts/watches';
import type { MethodDef } from '@shared/contracts/define';
import { openDatabase } from '@main/database/connection';
import { createContainer, AppContainer } from '@main/app/container';
import { registerIpcHandlers } from '@main/ipc';
import { FakeIpcMain, TEST_LOGS_DIR } from '@tests/utils/ipc-harness';

import { containerSecrets } from '@tests/utils/fake-safe-storage';

jest.mock('electron', () => jest.requireActual('@tests/utils/electron-mocks').electron());
jest.mock('electron-updater', () =>
  jest.requireActual('@tests/utils/electron-mocks').electronUpdater()
);
jest.mock('node-machine-id', () => ({ machineIdSync: () => 'test-machine-id' }));

const methods = (): Array<[string, string, MethodDef]> =>
  Object.entries(contract).flatMap(([namespace, defs]) =>
    Object.entries(defs as Record<string, MethodDef>).map(
      ([method, def]) => [namespace, method, def] as [string, string, MethodDef]
    )
  );

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Every object key a schema accepts, at any depth. */
function schemaKeys(schema: z.core.$ZodType): string[] {
  if (schema instanceof z.ZodObject) {
    return Object.entries(schema.shape as Record<string, z.core.$ZodType>).flatMap(
      ([key, value]) => [key, ...schemaKeys(value)]
    );
  }
  // zod 4 keeps a refinement on the schema itself; a transform or preprocess is a pipe.
  if (schema instanceof z.ZodPipe) return [...schemaKeys(schema.in), ...schemaKeys(schema.out)];
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  ) {
    return schemaKeys(schema.unwrap());
  }
  if (schema instanceof z.ZodArray) return schemaKeys(schema.element);
  if (schema instanceof z.ZodRecord) return schemaKeys(schema.valueType);
  // A discriminated union is a ZodUnion too.
  if (schema instanceof z.ZodUnion) {
    return (schema.options as z.core.$ZodType[]).flatMap(schemaKeys);
  }
  if (schema instanceof z.ZodIntersection) {
    return [...schemaKeys(schema.def.left), ...schemaKeys(schema.def.right)];
  }
  return [];
}

describe('IPC contract', () => {
  it('names every channel <namespace>:<kebab-method>, matching channels.ts, all unique', () => {
    const all = methods();
    for (const [namespace, method, def] of all) {
      expect(def.channel).toBe(`${namespace}:${kebab(method)}`);
      expect(def.channel).toBe(
        (CHANNELS as Record<string, Record<string, string>>)[namespace][method]
      );
    }
    expect(new Set(all.map(([, , def]) => def.channel)).size).toBe(all.length);

    const channelCount = Object.values(CHANNELS).reduce((n, ns) => n + Object.keys(ns).length, 0);
    expect(channelCount).toBe(all.length);
    // Event names never collide with invoke channels
    const eventNames: readonly string[] = EVENT_NAMES;
    expect(all.map(([, , def]) => def.channel).filter((c) => eventNames.includes(c))).toEqual([]);
  });

  it('watches, snipes and bookings (V4): list filters, the interval options, provider imports, no sync', () => {
    for (const namespace of ['watches', 'snipes', 'bookings'] as const) {
      const list = contract[namespace].list.request;
      expect(list.safeParse(undefined).success).toBe(true);
      expect(list.safeParse({}).success).toBe(true);
      expect(list.safeParse({ providerId: 'parkstay' }).success).toBe(true);
      expect(list.safeParse({ providerId: 'Not An Id' }).success).toBe(false);
    }
    expect(contract.watches.list.request.safeParse({ status: 'active' }).success).toBe(true);
    expect(contract.watches.list.request.safeParse({ status: 'armed' }).success).toBe(false);

    expect(WATCH_INTERVAL_OPTIONS).toEqual([15, 30, 60, 240, 720, 1440]);
    expect(DEFAULT_WATCH_INTERVAL).toBe(60);
    const interval = (minutes: number) =>
      contract.watches.update.request.safeParse({
        id: 1,
        updates: { checkIntervalMinutes: minutes },
      }).success;
    expect(WATCH_INTERVAL_OPTIONS.every(interval)).toBe(true);
    expect([5, 45, 0].some(interval)).toBe(false);
    expect(schemaKeys(contract.watches.create.request)).toContain('autoHold');
    expect(schemaKeys(contract.watches.create.request)).not.toContain('autoBook');

    expect(
      contract.bookings.import.request.safeParse({ providerId: 'parkstay', reference: 'PB123' })
        .success
    ).toBe(true);
    expect(Object.keys(CHANNELS.bookings)).not.toEqual(expect.arrayContaining(['sync']));
    expect(Object.values(CHANNELS.bookings)).not.toContain('bookings:sync-all');
    expect(Object.keys(contract.bookings)).toEqual(expect.not.arrayContaining(['sync', 'syncAll']));
  });

  it('trims a pasted sign-in link and drops tabs and newlines in it (zod 4 z.url())', () => {
    // Pinned so a change to this normalisation is deliberate: main checks the cleaned link.
    const request = contract.accounts.openSignInLink.request;
    const parsed = request.safeParse({
      providerId: 'parkstay',
      url: '  https://parkstay.dbca.wa.gov.au/sso\nlogin?next=%2F\t\n',
    });
    expect(parsed.success && parsed.data.url).toBe(
      'https://parkstay.dbca.wa.gov.au/ssologin?next=%2F'
    );
    for (const url of [' http://parkstay.dbca.wa.gov.au/', 'parkstay.dbca.wa.gov.au', '']) {
      expect(request.safeParse({ providerId: 'parkstay', url }).success).toBe(false);
    }
  });

  it('bounds a credentials save generously; the account service checks the real rules', () => {
    // Made-up values only
    const save = contract.accounts.saveCredentials.request;
    const ok = (values: Record<string, unknown>, confirmed: unknown[] = ['own']) =>
      save.safeParse({ providerId: 'rac', values, confirmed }).success;
    const many = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, i) => [`field${i}`, '1']));

    expect(ok({ memberNumber: '1234567890123' })).toBe(true);
    // Up to 1024 characters passes here (the service refuses over 256); 1025 does not
    expect(ok({ memberNumber: '1'.repeat(1024) })).toBe(true);
    expect(ok({ memberNumber: '1'.repeat(1025) })).toBe(false);
    // Keys: 64 characters at most, alphanumeric
    expect(ok({ [`k${'e'.repeat(63)}`]: '1' })).toBe(true);
    expect(ok({ [`k${'e'.repeat(64)}`]: '1' })).toBe(false);
    expect(ok({ 'member-number': '1' })).toBe(false);
    expect(ok({ memberNumber: 1234567890123 })).toBe(false);
    expect(ok(many(16))).toBe(true);
    expect(ok(many(17))).toBe(false);
    expect(
      ok(
        { memberNumber: '1' },
        Array.from({ length: 16 }, (_, i) => `s${i}`)
      )
    ).toBe(true);
    expect(
      ok(
        { memberNumber: '1' },
        Array.from({ length: 17 }, (_, i) => `s${i}`)
      )
    ).toBe(false);

    const copy = contract.accounts.copyCredential.request;
    expect(copy.safeParse({ providerId: 'rac', key: 'memberNumber' }).success).toBe(true);
    expect(copy.safeParse({ providerId: 'rac', key: `k${'e'.repeat(64)}` }).success).toBe(false);
  });

  it('has no request schema with a key named userId', () => {
    const offenders: string[] = [];
    let keysSeen = 0;
    for (const [namespace, method, def] of methods()) {
      const keys = schemaKeys(def.request);
      keysSeen += keys.length;
      if (keys.includes('userId')) offenders.push(`${namespace}.${method}`);
    }

    expect(offenders).toEqual([]);
    // The walk reaches nested keys, so an empty result means something
    expect(schemaKeys(contract.watches.update.request)).toEqual(
      expect.arrayContaining(['id', 'updates', 'location', 'externalId', 'stay', 'arrival'])
    );
    expect(keysSeen).toBeGreaterThan(80);
  });

  it('has no Gmail namespace (the OTP back end is gone, P7) and no inbox reads anywhere', () => {
    const src = path.resolve(__dirname, '../../../src');
    const files = ['preload', 'shared/contracts', 'renderer'].flatMap((dir) =>
      (fs.readdirSync(path.join(src, dir), { recursive: true }) as string[])
        .map((name) => path.join(src, dir, name))
        .filter((file) => /\.tsx?$/.test(file))
    );
    const offenders = files.filter((file) =>
      /getRecentEmails|testSearch|waitForEmail|['"]gmail:/.test(fs.readFileSync(file, 'utf8'))
    );

    expect(files.length).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
    expect(Object.keys(contract)).not.toContain('gmail');
    expect(Object.keys(CHANNELS)).not.toContain('gmail');
  });

  it('has no transitional auth namespace: ParkStay sign-in is accounts.* (V6)', () => {
    expect(Object.keys(contract)).not.toContain('auth');
    expect(Object.keys(CHANNELS)).not.toContain('auth');
    expect(Object.keys(contract.accounts).sort()).toEqual(
      [
        'list',
        'openSignInLink',
        'signIn',
        'signOut',
        'status',
        'saveCredentials',
        'copyCredential',
      ].sort()
    );
  });

  it('providers: experiments and setExperiment (R17) take a provider, an experiment id and a boolean', () => {
    expect(Object.keys(contract.providers).sort()).toEqual(
      [
        'accessStatus',
        'experiments',
        'list',
        'setExperiment',
        'notice',
        'acceptNotice',
        'withdrawNotice',
        'verify',
      ].sort()
    );
    expect(contract.providers.experiments.channel).toBe('providers:experiments');
    expect(contract.providers.setExperiment.channel).toBe('providers:set-experiment');
    const set = contract.providers.setExperiment.request;
    expect(
      set.safeParse({ providerId: 'rac', experimentId: 'autoCart', enabled: true }).success
    ).toBe(true);
    for (const bad of [
      { providerId: 'rac', experimentId: 'autoCart' },
      { providerId: 'rac', experimentId: 'auto-cart', enabled: false },
      { providerId: 'rac', experimentId: 'AutoCart', enabled: false },
      { providerId: 'RAC', experimentId: 'autoCart', enabled: false },
      { providerId: 'rac', experimentId: 'autoCart', enabled: 1 },
    ]) {
      expect(set.safeParse(bad).success).toBe(false);
    }
    expect(contract.providers.experiments.request.safeParse({ providerId: 'rac' }).success).toBe(
      true
    );
  });

  it('providers.verify takes a provider and, optionally, the stay being checked', () => {
    expect(contract.providers.verify.channel).toBe('providers:verify');
    const request = contract.providers.verify.request;
    const stay = { arrival: '2027-03-01', departure: '2027-03-03', adults: 2 };
    expect(request.safeParse({ providerId: 'rottnest' }).success).toBe(true);
    expect(request.safeParse({ providerId: 'rottnest', stay }).success).toBe(true);
    expect(request.safeParse({ providerId: 'Rottnest' }).success).toBe(false);
    expect(request.safeParse({ providerId: 'rottnest', stay: { arrival: 'soon' } }).success).toBe(
      false
    );
  });

  it('catalog.stayRules takes a place and a stay, and optionally units and stay types', () => {
    expect(contract.catalog.stayRules.channel).toBe('catalog:stay-rules');
    const request = contract.catalog.stayRules.request;
    const stay = { arrival: '2027-03-01', departure: '2027-03-03', adults: 2 };
    expect(request.safeParse({ key: 'rottnest:geordie-bay', stay }).success).toBe(true);
    expect(
      request.safeParse({
        key: 'rottnest:geordie-bay',
        stay,
        unitIds: ['GPV04'],
        unitKinds: ['cabin'],
      }).success
    ).toBe(true);
    for (const bad of [
      { key: 'rottnest:geordie-bay' },
      { key: 'no-key', stay },
      { key: 'rottnest:geordie-bay', stay, unitKinds: ['castle'] },
      { key: 'rottnest:geordie-bay', stay, unitIds: [''] },
    ]) {
      expect(request.safeParse(bad).success).toBe(false);
    }
  });

  it('providers: notice, acceptNotice and withdrawNotice take a provider, and a version to accept', () => {
    expect(contract.providers.notice.channel).toBe('providers:notice');
    expect(contract.providers.acceptNotice.channel).toBe('providers:accept-notice');
    expect(contract.providers.withdrawNotice.channel).toBe('providers:withdraw-notice');
    for (const method of [contract.providers.notice, contract.providers.withdrawNotice]) {
      expect(method.request.safeParse({ providerId: 'rottnest' }).success).toBe(true);
      expect(method.request.safeParse({ providerId: 'Rottnest' }).success).toBe(false);
    }
    const accept = contract.providers.acceptNotice.request;
    expect(accept.safeParse({ providerId: 'rottnest', version: 1 }).success).toBe(true);
    for (const bad of [
      { providerId: 'rottnest' },
      { providerId: 'rottnest', version: 0 },
      { providerId: 'rottnest', version: 1.5 },
      { providerId: 'rottnest', version: '1' },
    ]) {
      expect(accept.safeParse(bad).success).toBe(false);
    }
  });

  it('pays for holds in the app: snipes.openPayment and watches.openPayment take an id (V6)', () => {
    expect(contract.snipes.openPayment.channel).toBe('snipes:open-payment');
    expect(contract.watches.openPayment.channel).toBe('watches:open-payment');
    for (const method of [contract.snipes.openPayment, contract.watches.openPayment]) {
      expect(method.request.safeParse({ id: 4 }).success).toBe(true);
      expect(method.request.safeParse({ id: 'x' }).success).toBe(false);
    }
  });

  it('lets holds go: snipes.releaseHold and watches.releaseHold take an id (R18)', () => {
    expect(contract.snipes.releaseHold.channel).toBe('snipes:release-hold');
    expect(contract.watches.releaseHold.channel).toBe('watches:release-hold');
    for (const method of [contract.snipes.releaseHold, contract.watches.releaseHold]) {
      expect(method.request.safeParse({ id: 4 }).success).toBe(true);
      expect(method.request.safeParse({ id: 'x' }).success).toBe(false);
      expect(method.request.safeParse({}).success).toBe(false);
    }
  });

  describe('registration', () => {
    let container: AppContainer;
    let ipc: FakeIpcMain;

    beforeEach(() => {
      container = createContainer({
        db: openDatabase(':memory:'),
        logsDir: TEST_LOGS_DIR,
        ...containerSecrets(),
      });
      ipc = new FakeIpcMain();
      registerIpcHandlers(container, { isTrustedSender: () => true, ipc });
    });

    afterEach(() => {
      container.dispose();
    });

    it('registers exactly one handler per contract method and nothing else', () => {
      const expected = methods()
        .map(([, , def]) => def.channel)
        .sort();

      expect([...ipc.registrations].sort()).toEqual(expected);
    });
  });
});
