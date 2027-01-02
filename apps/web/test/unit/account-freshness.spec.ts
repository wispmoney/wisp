import type {FetchStatus} from '@tanstack/react-query';
import type {BankConnection, DataCoverage} from '@wisp/contracts';
import {mock} from 'node:test';
import {expect, test} from 'vitest';

import {
  accountCoverage,
  accountFreshness,
  banksInNeed,
  connectionProblems,
} from '../../src/features/banking/utils/account-freshness';
import {MOCK_CONNECTION} from '../data/bank-connection.data';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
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
    label: 'Imported\u00a0· up to 20\u00a0Nov',
    short: 'Up to 20\u00a0Nov',
    action: null,
  });
  expect(freshness(files, '2025-12-31')).toMatchObject({
    label: 'Imported\u00a0· up to 31\u00a0Dec\u00a02025',
  });
});

test('an imported account covered more than 35 days ago turns amber and offers a newer statement, unless its bank also syncs', () => {
  expect(freshness(files, '2026-10-22')).toMatchObject({tone: 'ok', action: null});
  expect(freshness(files, '2026-10-21')).toEqual({
    tone: 'warning',
    label: 'Imported\u00a0· up to 21\u00a0Oct',
    short: 'Up to 21\u00a0Oct',
    action: 'import',
  });
  expect(
    accountFreshness({
      connection: files,
      coveredThrough: '2025-11-04',
      now: NOW,
      bankSync: true,
      besideSync: true,
    }),
  ).toEqual({
    tone: 'quiet',
    label: 'Imported\u00a0· up to 4\u00a0Nov\u00a02025',
    short: 'Up to 4\u00a0Nov\u00a02025',
    action: null,
  });
});

test('an imported account with nothing covered offers a file; before coverage is known it names its source only', () => {
  expect(freshness(files, null)).toEqual({tone: 'quiet', label: 'Imported', action: 'import'});
  expect(freshness(files, undefined)).toEqual({tone: 'quiet', label: 'Imported', action: null});
});

test('without bank sync a bank account says only how far its data runs, and nothing before that is known', () => {
  const expired = {...MOCK_CONNECTION, status: 'EXPIRED' as const};
  expect(
    accountFreshness({
      connection: expired,
      coveredThrough: '2026-11-12',
      now: NOW,
      bankSync: false,
    }),
  ).toEqual({tone: 'quiet', label: 'Up to 12\u00a0Nov', action: null});
  expect(
    accountFreshness({
      connection: {...expired, lastSuccessfulSyncAt: null},
      coveredThrough: null,
      now: NOW,
      bankSync: false,
    }),
  ).toEqual({tone: 'quiet', label: 'No transactions yet', action: null});
  expect(
    accountFreshness({
      connection: expired,
      coveredThrough: undefined,
      now: NOW,
      bankSync: false,
    }),
  ).toBeNull();
});

test('a synced account says how long ago its last successful sync was, and after 24 hours without one the day of the last, quietly', () => {
  const synced = (ago: number) =>
    freshness({...MOCK_CONNECTION, lastSuccessfulSyncAt: new Date(NOW - ago).toISOString()});
  expect(synced(20_000)).toEqual({tone: 'ok', label: 'Synced just now', action: null});
  expect(synced(5 * 60_000)).toMatchObject({tone: 'ok', label: 'Synced 5 min ago'});
  expect(synced(2 * HOUR + 59 * 60_000)).toMatchObject({tone: 'ok', label: 'Synced 2h ago'});
  expect(synced(DAY - 1)).toMatchObject({tone: 'ok', label: 'Synced 23h ago'});
  expect(synced(DAY)).toEqual({tone: 'quiet', label: 'No updates since 25\u00a0Nov', action: null});
  expect(synced(365 * DAY)).toMatchObject({label: 'No updates since 26\u00a0Nov\u00a02025'});
  const added = {
    ...MOCK_CONNECTION,
    createdAt: new Date(NOW - HOUR).toISOString(),
    lastSuccessfulSyncAt: null,
  };
  expect(freshness(added)).toEqual({
    tone: 'quiet',
    label: 'Not synced yet',
    action: null,
  });
  expect(freshness({...added, syncStatus: 'RUNNING'})).toEqual({
    tone: 'quiet',
    label: 'Syncing…',
    action: null,
  });
});

test('a connection in trouble shows its reason, with Reconnect when reconnecting fixes it', () => {
  expect(
    freshness({
      ...MOCK_CONNECTION,
      status: 'EXPIRED',
      lastSuccessfulSyncAt: '2026-11-12T10:00:00.000Z',
    }),
  ).toEqual({
    tone: 'expired',
    label: 'Access has ended',
    detail: 'no updates since 12\u00a0Nov',
    action: 'reconnect',
    inList: {label: 'Access has ended'},
  });
  expect(freshness({...MOCK_CONNECTION, consentValidUntil: null})).toEqual({
    tone: 'expired',
    label: 'Access has ended',
    detail: 'syncing has stopped',
    action: 'reconnect',
    inList: {label: 'Access has ended'},
  });
  expect(freshness({...MOCK_CONNECTION, status: 'PENDING_AUTHORIZATION'})).toEqual({
    tone: 'warning',
    label: 'Not connected',
    detail: "the connection wasn't finished",
    action: 'reconnect',
    inList: {label: 'Connection not finished'},
  });
  expect(
    freshness({
      ...MOCK_CONNECTION,
      syncStatus: 'FAILED',
      lastSuccessfulSyncAt: '2026-11-19T10:00:00.000Z',
    }),
  ).toEqual({
    tone: 'warning',
    label: "Couldn't sync",
    detail: 'no updates since 19\u00a0Nov\u00a0· Wisp keeps trying',
    action: null,
    inList: {label: "Couldn't sync", detail: 'Wisp keeps trying'},
  });
});

test('a bank whose first fetch failed has its line in the list from the first day, and is in need only once it stays without data', () => {
  const failed: BankConnection = {
    ...MOCK_CONNECTION,
    createdAt: new Date(NOW - HOUR).toISOString(),
    lastSyncedAt: null,
    lastSuccessfulSyncAt: null,
    syncStatus: 'FAILED',
  };
  const line = {
    tone: 'warning',
    label: "Couldn't sync",
    detail: 'Wisp keeps trying',
    action: null,
    inList: {label: "Couldn't sync", detail: 'Wisp keeps trying'},
  };
  mock.timers.enable({apis: ['Date'], now: NOW});
  try {
    expect(connectionProblems(failed, NOW, true)).toMatchObject([line]);
    expect(freshness(failed)).toMatchObject(line);
    expect(banksInNeed([failed], NOW, true).count).toBe(0);
    const old = {...failed, createdAt: new Date(NOW - DAY).toISOString()};
    expect(connectionProblems(old, NOW, true)).toMatchObject([line]);
    expect(banksInNeed([old], NOW, true).count).toBe(1);
    expect(connectionProblems(failed, NOW, false)).toEqual([]);
  } finally {
    mock.timers.reset();
  }
});

test('a bank with a sync problem and access that ends soon names both, and access that ended is enough on its own', () => {
  mock.timers.enable({apis: ['Date'], now: NOW});
  const soon = new Date(2026, 10, 29, 23, 30).toISOString();
  const never = {lastSyncedAt: null, lastSuccessfulSyncAt: null};
  const stopped = {lastSuccessfulSyncAt: '2026-11-19T10:00:00.000Z'};
  const labels = (facts: Partial<BankConnection>) =>
    connectionProblems({...MOCK_CONNECTION, ...facts}, NOW, true).map(({label, action}) => [
      label,
      action,
    ]);
  const ends = ['Access ends in 3 days', 'reconnect'];
  try {
    for (const [facts, label] of [
      [
        {...never, syncStatus: 'FAILED', createdAt: new Date(NOW - HOUR).toISOString()},
        "Couldn't sync",
      ],
      [
        {...never, syncStatus: 'FAILED', createdAt: new Date(NOW - DAY).toISOString()},
        "Couldn't sync",
      ],
      [
        {...never, syncStatus: 'RUNNING', createdAt: new Date(NOW - DAY).toISOString()},
        'No transactions yet',
      ],
      [
        {...never, syncStatus: 'RATE_LIMITED', createdAt: new Date(NOW - DAY).toISOString()},
        'The bank limits syncing',
      ],
      [{...stopped, syncStatus: 'FAILED'}, "Couldn't sync"],
      [{...stopped, syncStatus: 'PARTIAL'}, "Couldn't get everything yet"],
      [{...stopped, syncStatus: 'RATE_LIMITED'}, 'The bank limits syncing'],
    ] satisfies [Partial<BankConnection>, string][]) {
      expect(labels({...facts, consentValidUntil: soon})).toEqual([[label, null], ends]);
      expect(labels(facts)).toEqual([[label, null]]);
      expect(labels({...facts, status: 'EXPIRED'})).toEqual([['Access has ended', 'reconnect']]);
    }
    expect(
      banksInNeed(
        [{...MOCK_CONNECTION, ...stopped, syncStatus: 'FAILED', consentValidUntil: soon}],
        NOW,
        true,
      ).count,
    ).toBe(1);
  } finally {
    mock.timers.reset();
  }
});

test('banks in need are counted, in the strongest colour among them', () => {
  const synced = {...MOCK_CONNECTION, lastSuccessfulSyncAt: '2026-11-19T10:00:00.000Z'};
  const failing: BankConnection = {...synced, syncStatus: 'FAILED'};
  const ended: BankConnection = {...synced, status: 'EXPIRED'};
  expect(banksInNeed([files, failing], NOW, true)).toEqual({count: 1, tone: 'attention'});
  expect(banksInNeed([failing, ended, failing], NOW, true)).toEqual({count: 3, tone: 'negative'});
});

test('access that ends within a week asks to reconnect before it stops', () => {
  mock.timers.enable({apis: ['Date'], now: NOW});
  try {
    expect(
      freshness({
        ...MOCK_CONNECTION,
        consentValidUntil: new Date(2026, 10, 29, 23, 30).toISOString(),
        lastSuccessfulSyncAt: new Date(NOW).toISOString(),
      }),
    ).toEqual({
      tone: 'warning',
      label: 'Access ends in 3 days',
      detail: 'reconnect to keep syncing',
      action: 'reconnect',
      inList: {label: 'Access ends in 3 days'},
    });
  } finally {
    mock.timers.reset();
  }
});

test('how far an account runs is known once an answer that lists it is in, and never for a hidden one', () => {
  const account = {id: 'daily', isHidden: false};
  const covering = (...ids: string[]): DataCoverage => ({
    from: '2026-10-28',
    to: '2026-11-26',
    lastCoveredDay: null,
    accounts: ids.map((bankAccountId) => ({
      bankAccountId,
      source: 'file',
      coveredFrom: null,
      coveredThrough: null,
      ranges: [],
      balance: null,
    })),
  });
  const read = (data: DataCoverage | undefined, fetchStatus: FetchStatus) => ({
    data,
    fetchStatus,
    isPlaceholderData: false,
  });
  const none = {coveredFrom: undefined, coveredThrough: undefined};
  expect(accountCoverage(read(covering('daily'), 'fetching'), account)).toEqual({
    coveredFrom: null,
    coveredThrough: null,
    knowledge: 'known',
  });
  for (const data of [undefined, covering('savings')]) {
    expect(accountCoverage(read(data, 'fetching'), account)).toEqual({
      ...none,
      knowledge: 'awaited',
    });
    for (const fetchStatus of ['idle', 'paused'] as const)
      expect(accountCoverage(read(data, fetchStatus), account)).toEqual({
        ...none,
        knowledge: 'unknown',
      });
  }
  expect(
    accountCoverage(read(covering('savings'), 'fetching'), {...account, isHidden: true}),
  ).toEqual({...none, knowledge: 'unknown'});
});
