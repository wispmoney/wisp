// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';
import {addDays, set} from 'date-fns';

import {accountFreshness} from '../../src/features/accounts/utils/account-freshness';
import {MOCK_CONNECTION} from '../data/bank-connection.data';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Thursday 26 November 2026, mid-afternoon local time. */
const NOW = new Date(2026, 10, 26, 15, 0).getTime();
const files: BankConnection = {
  ...MOCK_CONNECTION,
  provider: 'file',
  aspspName: 'Imported files',
  consentValidUntil: null,
  syncStatus: 'IDLE',
};

const freshness = (connection: BankConnection, coveredThrough?: string | null) =>
  accountFreshness({connection, coveredThrough, now: NOW, bankSync: true});

test('an imported account runs up to its own last covered day', () => {
  expect(freshness(files, '2026-11-20')).toEqual({
    tone: 'ok',
    label: 'Imported · up to 20 Nov',
    action: null,
  });
  expect(freshness(files, '2025-12-31')).toMatchObject({label: 'Imported · up to 31 Dec 2025'});
});

test('an imported account covered more than 35 days ago turns amber and offers a newer file, unless its bank also syncs', () => {
  // 21 October is 36 days before 26 November; 22 October is 35.
  expect(freshness(files, '2026-10-22')).toMatchObject({tone: 'ok', action: null});
  expect(freshness(files, '2026-10-21')).toEqual({
    tone: 'warning',
    label: 'Imported · up to 21 Oct',
    detail: '36 days ago',
    action: 'import',
  });
  // Under a bank that also syncs, an old imported account keeps its date, muted.
  expect(
    accountFreshness({
      connection: files,
      coveredThrough: '2025-11-04',
      now: NOW,
      bankSync: true,
      besideSync: true,
    }),
  ).toEqual({tone: 'quiet', label: 'Imported · up to 4 Nov 2025', action: null});
});

test('an imported account with nothing covered offers a file; before coverage is known it names its source only', () => {
  expect(freshness(files, null)).toEqual({tone: 'quiet', label: 'Imported', action: 'import'});
  expect(freshness(files, undefined)).toEqual({tone: 'quiet', label: 'Imported', action: null});
});

test('without bank sync a bank account says only how far its data runs', () => {
  const expired = {...MOCK_CONNECTION, status: 'EXPIRED' as const};
  expect(
    accountFreshness({
      connection: expired,
      coveredThrough: '2026-11-12',
      now: NOW,
      bankSync: false,
    }),
  ).toEqual({tone: 'quiet', label: 'Up to 12 Nov', action: null});
  expect(
    accountFreshness({
      connection: {...expired, lastSuccessfulSyncAt: null},
      coveredThrough: null,
      now: NOW,
      bankSync: false,
    }),
  ).toEqual({tone: 'quiet', label: 'No transactions yet', action: null});
});

test('a synced account says how long ago its last successful sync was', () => {
  const synced = (ago: number) =>
    freshness({...MOCK_CONNECTION, lastSuccessfulSyncAt: new Date(NOW - ago).toISOString()});
  expect(synced(20_000)).toEqual({tone: 'ok', label: 'Synced just now', action: null});
  expect(synced(5 * 60_000)).toMatchObject({tone: 'ok', label: 'Synced 5 min ago'});
  expect(synced(2 * HOUR + 59 * 60_000)).toMatchObject({tone: 'ok', label: 'Synced 2h ago'});
  // Over a day without one is worth noticing, though nothing is broken yet.
  expect(synced(3 * DAY)).toEqual({tone: 'warning', label: 'Synced 3 days ago', action: null});
  expect(freshness({...MOCK_CONNECTION, lastSuccessfulSyncAt: null})).toEqual({
    tone: 'quiet',
    label: 'Not synced yet',
    action: null,
  });
  expect(
    freshness({...MOCK_CONNECTION, lastSuccessfulSyncAt: null, syncStatus: 'RUNNING'}),
  ).toEqual({tone: 'quiet', label: 'Syncing…', action: null});
});

test('a connection in trouble shows its reason, with Reconnect when reconnecting fixes it', () => {
  expect(
    freshness({
      ...MOCK_CONNECTION,
      status: 'EXPIRED',
      lastSuccessfulSyncAt: '2026-11-12T10:00:00.000Z',
    }),
  ).toEqual({
    tone: 'warning',
    label: 'Access expired',
    detail: 'no updates since 12 Nov',
    action: 'reconnect',
  });
  expect(freshness({...MOCK_CONNECTION, consentValidUntil: null})).toEqual({
    tone: 'warning',
    label: 'Access expired',
    detail: 'automatic sync has stopped',
    action: 'reconnect',
  });
  expect(freshness({...MOCK_CONNECTION, status: 'PENDING_AUTHORIZATION'})).toEqual({
    tone: 'warning',
    label: 'Not connected',
    detail: 'the bank did not finish authorizing',
    action: 'reconnect',
  });
  // A failed sync retries on its own, so it has nothing to press.
  expect(
    freshness({
      ...MOCK_CONNECTION,
      syncStatus: 'FAILED',
      lastSuccessfulSyncAt: '2026-11-19T10:00:00.000Z',
      lastSyncError: 'Synthetic bank refresh failed.',
    }),
  ).toEqual({
    tone: 'warning',
    label: 'Sync failed',
    detail: 'no updates since 19 Nov · retries on its own',
    action: null,
  });
});

test('access that ends within a week asks to reconnect before it stops', () => {
  const ends = set(addDays(Date.now(), 3), {hours: 23, minutes: 30}).toISOString();
  expect(
    accountFreshness({
      connection: {
        ...MOCK_CONNECTION,
        consentValidUntil: ends,
        lastSuccessfulSyncAt: new Date().toISOString(),
      },
      now: Date.now(),
      bankSync: true,
    }),
  ).toEqual({
    tone: 'warning',
    label: 'Access ends in 3 days',
    detail: 'reconnect to keep syncing',
    action: 'reconnect',
    soon: true,
  });
});
