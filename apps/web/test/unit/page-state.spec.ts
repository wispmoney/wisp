import {type BankConnection, SYNC_BROKEN_AFTER_MS} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {arrivalOf, hasOnlyHiddenAccounts} from '../../src/features/banking/utils/first-fetch';
import {
  type PageFacts,
  type PageState,
  isMessageAlone,
  pageStateOf,
  withoutCurrency,
} from '../../src/features/banking/utils/page-state';
import {MOCK_CONNECTION} from '../data/bank-connection.data';
import {importedFiles} from '../data/bank-import.data';

const bank = (fields: Partial<BankConnection>): BankConnection => ({
  ...MOCK_CONNECTION,
  createdAt: new Date().toISOString(),
  lastSyncedAt: null,
  lastSuccessfulSyncAt: null,
  syncStatus: 'QUEUED',
  ...fields,
});
const synced = bank({syncStatus: 'SUCCEEDED', lastSyncedAt: '2026-11-12T09:00:00Z'});
const readAgain = {...synced, syncStatus: 'RUNNING'} as const;
const queued = bank({});
const silent = bank({syncStatus: 'RATE_LIMITED', createdAt: '2026-01-01T09:00:00Z'});
const failed = bank({syncStatus: 'FAILED'});
const expired = bank({syncStatus: 'EXPIRED', status: 'EXPIRED'});
const EUR = {currency: 'EUR', setupRequired: false, recalculating: false};
const failure = {error: new Error('Example'), retry: () => undefined};
const offline = {error: new Error('Offline'), retry: () => undefined};

const READ: PageFacts = {
  now: Date.now(),
  banks: [synced],
  areAllHidden: false,
  banksFailure: undefined,
  offline: undefined,
  awaitsImportAnswer: false,
  settings: EUR,
  isCurrencyKnown: true,
  hasData: true,
};
const NO_SETTINGS = {settings: undefined, isCurrencyKnown: false};
const RECALCULATING = {settings: {...EUR, recalculating: true}};
const HIDDEN = {areAllHidden: true};
const ASKING = {settings: {...EUR, currency: null, setupRequired: true}};

const CASES: [string, Partial<PageFacts>, PageState['is']][] = [
  ['everything read', {}, 'data'],
  ['a synced bank without payments', {hasData: false}, 'data'],
  ['own data before the banks', {banks: undefined}, 'data'],
  ['own data beside a new bank', {banks: [synced, queued]}, 'data'],
  ['own data without a connected bank', {banks: []}, 'data'],

  ['banks unread, own data unread', {banks: undefined, hasData: undefined}, 'unread'],
  ['banks unread, own answer empty', {banks: undefined, hasData: false}, 'unread'],
  ['a new bank, own data unread', {banks: [queued], hasData: undefined}, 'unread'],
  ['currency unread', NO_SETTINGS, 'unread'],
  ['no bank, importing unread', {banks: [], hasData: false, awaitsImportAnswer: true}, 'unread'],

  ['no bank', {banks: [], hasData: undefined}, 'nothing'],
  ['no bank, currency unread', {banks: [], hasData: undefined, ...NO_SETTINGS}, 'nothing'],
  ['no bank, offline', {banks: [], hasData: false, offline}, 'nothing'],
  ['no bank, own data failed', {banks: [], hasData: 'failed'}, 'nothing'],
  ['files without imports', {banks: [importedFiles([])], hasData: false}, 'nothing'],

  ['a synced bank, own data failed', {hasData: 'failed'}, 'data'],
  ['a new bank, own data failed', {banks: [queued], hasData: 'failed'}, 'data'],

  ['no main currency', ASKING, 'asking'],
  ['totals recalculated', RECALCULATING, 'recalculating'],
  ['totals recalculated, offline', {...RECALCULATING, offline}, 'data'],

  ['a new bank', {banks: [queued], hasData: false}, 'firstFetch'],
  ['a new bank beside a silent one', {banks: [silent, queued], hasData: false}, 'firstFetch'],
  ['a new bank, recalculating', {...RECALCULATING, banks: [queued], hasData: false}, 'firstFetch'],
  [
    'a new bank, not queued yet',
    {banks: [bank({syncStatus: 'IDLE'})], hasData: false},
    'firstFetch',
  ],
  [
    'a new bank, being read',
    {banks: [bank({syncStatus: 'RUNNING'})], hasData: false},
    'firstFetch',
  ],
  ['a synced bank, read again', {banks: [readAgain], hasData: false}, 'data'],
  ['a bank silent for a day', {banks: [silent], hasData: false}, 'firstFetch'],

  ['only hidden accounts', {...HIDDEN, hasData: false}, 'allHidden'],
  ['only hidden accounts, own data unread', {...HIDDEN, hasData: undefined}, 'allHidden'],
  ['only hidden accounts, own data failed', {...HIDDEN, hasData: 'failed'}, 'allHidden'],
  [
    'only hidden accounts, recalculating',
    {...RECALCULATING, ...HIDDEN, hasData: false},
    'allHidden',
  ],
  ['only hidden accounts, no main currency', {...ASKING, ...HIDDEN, hasData: false}, 'asking'],
  ['only hidden accounts on a page that lists them', {...HIDDEN, hasData: true}, 'data'],
  [
    'only hidden accounts, a failed first fetch',
    {...HIDDEN, banks: [failed], hasData: false},
    'bankFailed',
  ],

  ['a failed first fetch', {banks: [failed], hasData: false}, 'bankFailed'],
  ['an expired first fetch', {banks: [expired], hasData: false}, 'bankFailed'],
  [
    'a failed first fetch, recalculating',
    {...RECALCULATING, banks: [failed], hasData: false},
    'bankFailed',
  ],
  ['a failed first fetch beside own data', {banks: [failed]}, 'data'],
  ['a new bank, offline', {banks: [queued], hasData: false, offline}, 'offline'],
  ['a failed bank, offline', {banks: [failed], hasData: false, offline}, 'offline'],
  [
    'banks unread, offline',
    {banks: undefined, banksFailure: offline, hasData: false, offline},
    'offline',
  ],
  [
    'banks failed, own answer empty',
    {banks: undefined, banksFailure: failure, hasData: false},
    'failed',
  ],
  [
    'banks failed, own data unread',
    {banks: undefined, banksFailure: failure, hasData: undefined},
    'data',
  ],
  ['banks failed, own data', {banks: undefined, banksFailure: failure}, 'data'],
];

const BESIDE_OWN_DATA: [
  string,
  BankConnection[],
  Record<'unread' | 'none' | 'some' | 'failed', string>,
][] = [
  ['a synced bank', [synced], {unread: 'data', none: 'data', some: 'data', failed: 'data'}],
  ['a new bank', [queued], {unread: 'unread', none: 'firstFetch', some: 'data', failed: 'data'}],
  [
    'a failed bank',
    [failed],
    {unread: 'unread', none: 'bankFailed', some: 'data', failed: 'bankFailed'},
  ],
  [
    'an expired bank',
    [expired],
    {unread: 'unread', none: 'bankFailed', some: 'data', failed: 'bankFailed'},
  ],
  [
    'a failed bank beside a synced one',
    [synced, failed],
    {unread: 'unread', none: 'bankFailed', some: 'data', failed: 'data'},
  ],
  [
    'a failed bank beside a new one',
    [queued, failed],
    {unread: 'unread', none: 'firstFetch', some: 'data', failed: 'data'},
  ],
];
const OWN_DATA = {unread: undefined, none: false, some: true, failed: 'failed'} as const;

describe('what a page shows, from what is read so far', () => {
  test.each(BESIDE_OWN_DATA)('%s, whatever is read of the own data', (_name, banks, states) => {
    const found = Object.entries(OWN_DATA).map(([read, hasData]) => [
      read,
      pageStateOf({...READ, banks, hasData}).is,
    ]);
    expect(Object.fromEntries(found)).toEqual(states);
  });

  test('transactions are only promised while a bank may still send them', () => {
    expect(arrivalOf(undefined)).toBe('none');
    expect(arrivalOf([synced])).toBe('awaited');
    expect(arrivalOf([queued, failed])).toBe('awaited');
    expect(arrivalOf([synced, failed])).toBe('none');
    expect(arrivalOf([expired])).toBe('none');
  });

  test('all accounts are hidden only when there is one, none is shown and no bank is still to answer', () => {
    const [account] = MOCK_CONNECTION.bankAccounts;
    const withHidden = (...hidden: boolean[]) => ({
      ...synced,
      bankAccounts: hidden.map((isHidden) => ({...account, isHidden})),
    });
    expect(hasOnlyHiddenAccounts([withHidden(true, true)])).toBe(true);
    expect(hasOnlyHiddenAccounts([withHidden(true, false)])).toBe(false);
    expect(hasOnlyHiddenAccounts([withHidden()])).toBe(false);
    expect(hasOnlyHiddenAccounts([withHidden(true), {...queued, bankAccounts: []}])).toBe(false);
  });

  test.each(CASES)('%s', (_name, facts, state) => {
    expect(pageStateOf({...READ, ...facts}).is).toBe(state);
  });

  test('a first fetch turns late at the moment the page counts with, a day after the bank was added', () => {
    const createdAt = '2026-01-01T09:00:00Z';
    const banks = [bank({createdAt})];
    const stateAfter = (age: number) =>
      pageStateOf({...READ, banks, hasData: false, now: Date.parse(createdAt) + age});
    expect(stateAfter(SYNC_BROKEN_AFTER_MS - 1)).toMatchObject({is: 'firstFetch', isLate: false});
    expect(stateAfter(SYNC_BROKEN_AFTER_MS)).toMatchObject({is: 'firstFetch', isLate: true});
  });

  test('a waiting message names only the banks that are still on their first fetch', () => {
    const state = pageStateOf({...READ, banks: [synced, queued], hasData: false});
    expect(state).toEqual({is: 'firstFetch', isLate: false, connections: [queued], now: READ.now});
    expect(pageStateOf({...READ, banks: [silent], hasData: false})).toMatchObject({isLate: true});
    expect(pageStateOf({...READ, banks: [silent, queued], hasData: false})).toMatchObject({
      isLate: false,
    });
  });

  test.each([
    ['a new bank', {banks: [queued]}, ASKING, 'asking', 'firstFetch'],
    ['a failed bank', {banks: [failed]}, ASKING, 'asking', 'bankFailed'],
    ['banks unread', {banks: undefined}, ASKING, 'asking', 'unread'],
    [
      'banks failed',
      {banks: undefined, banksFailure: failure},
      RECALCULATING,
      'recalculating',
      'failed',
    ],
  ] satisfies [string, Partial<PageFacts>, Partial<PageFacts>, string, string][])(
    '%s without payments is known beside a question or a wait about totals (%#)',
    (_name, facts, settings, state, otherwise) => {
      const page = pageStateOf({...READ, ...settings, ...facts, hasData: false});
      expect(page.is).toBe(state);
      expect(withoutCurrency(page).is).toBe(otherwise);
    },
  );

  test('the message stands alone unless data is on its way or there is some', () => {
    const isAlone = (facts: Partial<PageFacts>) => isMessageAlone(pageStateOf({...READ, ...facts}));
    expect(isAlone({banks: [], hasData: false})).toBe(true);
    expect(isAlone(ASKING)).toBe(true);
    expect(isAlone({banks: [silent], hasData: false})).toBe(true);
    expect(isAlone({banks: [queued], hasData: false})).toBe(false);
    expect(isAlone({banks: [failed], hasData: false})).toBe(true);
    expect(isAlone(RECALCULATING)).toBe(false);
    expect(isAlone({})).toBe(false);
  });
});
