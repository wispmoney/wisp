import type {ReportScope} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {
  type MissingRuns,
  type PartlyCovered,
  type ScopeNotes,
  coverNote,
  joinedDuring,
  joinedInside,
  leaveOutWords,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
  reachableMissingDays,
  startedInWindow,
} from '../../src/features/banking/utils/scope-notes';
import {reportScope} from '../data/report-scope.data';

const TODAY = '2026-11-12';
const NONE: ScopeNotes = {chosen: undefined, behind: [], others: ['Current'], outOfDate: []};
const late = (bankAccountId: string) => ({bankAccountId, coveredThrough: '2026-11-02'});
const old = (bankAccountId: string, coveredThrough = '2026-08-31') => ({
  bankAccountId,
  coveredThrough,
});
const empty = (bankAccountId: string) => ({bankAccountId, coveredThrough: null});
const same = (id: string) => id;

const cover = (covered: PartlyCovered) => coverNote(covered, same, TODAY);
const coverWords = (covered: PartlyCovered) => cover(covered)?.words;
const coverGroups = (covered: PartlyCovered) => cover(covered)?.groups?.(same);
const missingDaysWords = (missingDays: MissingRuns, on?: string) => coverWords({missingDays, on});
const missingDaysList = (missingDays: MissingRuns, on?: string) =>
  coverGroups({missingDays, on})?.[0].accounts;

const said = (notes: Partial<ScopeNotes>) => {
  const missing = missingDataOf({...NONE, ...notes});
  return missing && missingDataTitle(missing, same, TODAY);
};
const listed = (notes: Partial<ScopeNotes>) =>
  missingDataGroups(missingDataOf({...NONE, ...notes})!, same, TODAY, () => undefined).map(
    ({title, accounts, note, action}) => ({
      title,
      accounts: accounts.map(({name, detail}) => [name, detail].filter(Boolean).join(': ')),
      note,
      action: action?.label,
    }),
  );

describe('the line above a report about accounts without recent data', () => {
  test.each<[string, Partial<ScopeNotes>, string | undefined]>([
    ['nothing missing', {}, undefined],
    ['one account behind', {behind: [late('Savings')]}, 'Savings has no data after 2\u00a0Nov'],
    [
      'every account equally behind',
      {behind: [late('Savings'), late('Current')], others: []},
      undefined,
    ],
    ['one old account', {outOfDate: [old('Card')]}, 'Card has no data after 31\u00a0Aug'],
    [
      'a last day in an earlier year',
      {outOfDate: [old('Card', '2025-08-31')]},
      'Card has no data after 31\u00a0Aug\u00a02025',
    ],
    ['one account without any data', {outOfDate: [empty('Shared')]}, 'Shared has no data yet'],
    [
      'several without any data',
      {outOfDate: [empty('Shared'), empty('Holiday')]},
      '2 accounts have no data yet',
    ],
    [
      'several behind',
      {behind: [late('Savings'), late('Bills')]},
      '2 accounts have no recent data',
    ],
    ['several old', {outOfDate: [old('Card'), old('Joint')]}, '2 accounts have no recent data'],
    [
      'every kind',
      {behind: [late('Savings')], outOfDate: [old('Card'), empty('Shared')]},
      '3 accounts have no recent data',
    ],
  ])('%s', (_name, notes, words) => {
    expect(said(notes)).toBe(words);
  });

  test('its list has a group for each kind, with what each means for the totals', () => {
    expect(
      listed({
        behind: [late('Savings'), late('Bills')],
        outOfDate: [old('Card'), empty('Shared'), old('Joint', '2025-08-31')],
      }),
    ).toEqual([
      {
        title: 'Your totals stop at 2\u00a0Nov',
        accounts: ['Savings: No data after 2\u00a0Nov', 'Bills: No data after 2\u00a0Nov'],
        note: undefined,
        action: 'Leave them out',
      },
      {
        title: 'No data for over a month',
        accounts: ['Card: No data after 31\u00a0Aug', 'Joint: No data after 31\u00a0Aug\u00a02025'],
        note: "These don't hold your totals back. Their older transactions still count.",
        action: undefined,
      },
      {title: 'No data yet', accounts: ['Shared'], note: undefined, action: undefined},
    ]);
  });

  test('its list words a group of one account for that account', () => {
    expect(
      listed({behind: [late('Savings')], outOfDate: [old('Card')]}).map(({note, action}) => [
        note,
        action,
      ]),
    ).toEqual([
      [undefined, 'Leave out Savings'],
      ["It doesn't hold your totals back. Its older transactions still count.", undefined],
    ]);
  });

  test('its list of accounts that all have no data yet has no heading', () => {
    expect(listed({outOfDate: [empty('Shared'), empty('Holiday')]})).toEqual([
      {title: undefined, accounts: ['Shared', 'Holiday'], note: undefined, action: undefined},
    ]);
  });
});

test('a button that leaves out an account with a long name says so shortly, and in full to a screen reader', () => {
  const name = 'Example Joint Household Account';
  expect(leaveOutWords([late(name)], same)).toEqual({
    label: 'Leave it out',
    spoken: `Leave it out, ${name}`,
  });
});

describe('the note on days without data between two statements', () => {
  const run = (bankAccountId: string, from: string, to = from) => ({bankAccountId, from, to});
  const one = run('Savings', '2026-10-05', '2026-10-06');
  const later = run('Savings', '2026-10-09');
  const other = run('Card', '2026-10-06');

  test('names the days of one account, and counts any more, which its list names with their days', () => {
    expect(missingDaysWords([one])).toBe('Savings has no data for 5\u00a0–\u00a06\u00a0Oct');
    expect(missingDaysWords([one, later])).toBe('Savings has no data for some days');
    expect(missingDaysWords([one, later, other])).toBe('2 accounts have no data for some days');
    expect(missingDaysList([one, later, other])).toEqual([
      {id: 'Savings', name: 'Savings', detail: '5\u00a0–\u00a06\u00a0Oct, 9\u00a0Oct'},
      {id: 'Card', name: 'Card', detail: '6\u00a0Oct'},
    ]);
  });

  test('days in another year say which one', () => {
    const lastYear = run('Savings', '2025-10-05');
    const overNewYear = run('Card', '2025-12-30', '2026-01-02');
    expect(missingDaysWords([lastYear])).toBe('Savings has no data for 5\u00a0Oct\u00a02025');
    expect(missingDaysWords([lastYear, other], '2025-10-05')).toBe(
      '2 accounts have no data for 5\u00a0Oct\u00a02025',
    );
    expect(missingDaysList([lastYear, one, overNewYear])?.map(({detail}) => detail)).toEqual([
      '5\u00a0Oct\u00a02025, 5\u00a0–\u00a06\u00a0Oct',
      '30\u00a0Dec\u00a02025\u00a0– 2\u00a0Jan\u00a02026',
    ]);
  });

  test('about one day, it says that day, which its list leaves out', () => {
    const on = '2026-10-06';
    expect(missingDaysWords([one, other], on)).toBe('2 accounts have no data for 6\u00a0Oct');
    expect(missingDaysList([one, other], on)).toEqual([
      {id: 'Savings', name: 'Savings', detail: undefined},
      {id: 'Card', name: 'Card', detail: undefined},
    ]);
  });

  test('leaving out the account behind can bring up days it kept out of the totals', () => {
    const gapped = {
      bankAccountId: 'Card',
      source: 'file' as const,
      coveredFrom: '2026-09-01',
      coveredThrough: '2026-10-14',
      ranges: [
        {from: '2026-09-01', to: '2026-10-09'},
        {from: '2026-10-12', to: '2026-10-14'},
      ],
      balance: null,
    };
    const behind = {
      bankAccountId: 'Savings',
      source: 'file' as const,
      coveredFrom: '2026-09-01',
      coveredThrough: '2026-10-08',
      ranges: [{from: '2026-09-01', to: '2026-10-08'}],
      balance: null,
    };
    const all = {...NONE, behind: [{...behind}], others: ['Card']};
    const rest = {...NONE, chosen: ['Card'], others: ['Card']};
    const october = {start: '2026-10-01', end: '2026-10-31'};
    expect(reachableMissingDays([gapped, behind], [all], october)).toEqual([]);
    expect(reachableMissingDays([gapped, behind], [all, rest], october)).toEqual([
      [run('Card', '2026-10-10', '2026-10-11')],
    ]);
  });
});

describe('the note on accounts that joined later', () => {
  test('covers accounts whose first covered day is in the window, not one with a gap at its start', () => {
    const covered = (bankAccountId: string, coveredFrom: string | null) => ({
      bankAccountId,
      source: 'file' as const,
      coveredFrom,
      coveredThrough: coveredFrom && '2026-11-02',
      ranges: coveredFrom ? [{from: '2026-10-20', to: '2026-11-02'}] : [],
      balance: null,
    });
    const accounts = [
      covered('Current', '2026-10-20'),
      covered('Gapped', '2026-01-05'),
      covered('Empty', null),
    ];
    expect(
      startedInWindow({from: '2026-10-14', to: TODAY, lastCoveredDay: '2026-11-02', accounts}),
    ).toEqual([{bankAccountId: 'Current', coveredFrom: '2026-10-20'}]);
  });

  const savings = {bankAccountId: 'Savings', coveredFrom: '2026-10-06'};
  const card = {bankAccountId: 'Card', coveredFrom: '2025-12-10'};

  test('names one account, and counts several, which its list names with their first day', () => {
    expect(coverWords({newAccounts: [savings]})).toBe('Savings counts from 6\u00a0Oct');
    expect(coverWords({newAccounts: [savings, card]})).toBe('2 accounts count from a later date');
    expect(coverGroups({newAccounts: [savings, card]})?.[0].accounts).toEqual([
      {id: 'Savings', name: 'Savings', detail: 'From 6\u00a0Oct'},
      {id: 'Card', name: 'Card', detail: 'From 10\u00a0Dec\u00a02025'},
    ]);
  });
});

describe('the one line on accounts that start later or have days missing', () => {
  const from = (bankAccountId: string, coveredFrom = '2026-10-03') => ({
    bankAccountId,
    coveredFrom,
  });
  const lacks = (bankAccountId: string, day = '2026-10-05') => ({
    bankAccountId,
    from: day,
    to: day,
  });

  test.each<[string, PartlyCovered, string | undefined, (string | undefined)[] | undefined]>([
    ['neither kind', {newAccounts: [], missingDays: []}, undefined, undefined],
    ['one that started later', {newAccounts: [from('A')]}, 'A counts from 3\u00a0Oct', undefined],
    [
      'several that started later',
      {newAccounts: [from('A'), from('B')]},
      '2 accounts count from a later date',
      [undefined],
    ],
    [
      'one without some days',
      {missingDays: [lacks('A')]},
      'A has no data for 5\u00a0Oct',
      undefined,
    ],
    [
      'several without some days',
      {missingDays: [lacks('A'), lacks('B')]},
      '2 accounts have no data for some days',
      [undefined],
    ],
    [
      'both kinds in separate accounts',
      {
        newAccounts: [from('A'), from('B'), from('C')],
        missingDays: [lacks('D'), lacks('E'), lacks('E', '2026-10-08')],
      },
      '5 accounts start later or have days missing',
      ['Data starts later', 'No data for some days'],
    ],
    [
      'both kinds with one account in both',
      {newAccounts: [from('A'), from('B')], missingDays: [lacks('B'), lacks('C')]},
      '3 accounts start later or have days missing',
      ['Data starts later', 'No data for some days'],
    ],
    [
      'one account with both',
      {newAccounts: [from('A')], missingDays: [lacks('A')]},
      'A starts later and has days missing',
      ['Data starts later', 'No data for some days'],
    ],
  ])('%s', (_case, covered, words, titles) => {
    expect(coverWords(covered)).toBe(words);
    expect(coverGroups(covered)?.map(({title}) => title)).toEqual(titles);
  });

  test('an account of both kinds is listed under each, with its first day and with its days', () => {
    const covered = {
      newAccounts: [from('A'), from('B', '2025-12-10')],
      missingDays: [lacks('B'), lacks('B', '2026-10-08')],
    };
    expect(coverGroups(covered)?.map(({accounts}) => accounts)).toEqual([
      [
        {id: 'A', name: 'A', detail: 'From 3\u00a0Oct'},
        {id: 'B', name: 'B', detail: 'From 10\u00a0Dec\u00a02025'},
      ],
      [{id: 'B', name: 'B', detail: '5\u00a0Oct, 8\u00a0Oct'}],
    ]);
  });

  test.each<[string, Partial<ReportScope>, string[]]>([
    ['one that started before the period', {newAccounts: [from('A', '2026-09-20')]}, []],
    ['one that started on its first day', {newAccounts: [from('A', '2026-10-01')]}, []],
    ['one that started inside it', {newAccounts: [from('A')]}, ['A']],
    ['the only one', {bankAccountIds: ['A'], newAccounts: [from('A')]}, []],
    [
      'the only one beside one without data',
      {newAccounts: [from('A')], outOfDate: [empty('B')]},
      [],
    ],
    [
      'the only one beside one that starts after the period',
      {newAccounts: [from('A')], laterAccounts: [from('B', '2026-11-05')]},
      [],
    ],
    [
      'two, with which all the data starts',
      {newAccounts: [from('A'), from('B', '2026-10-05')]},
      ['B'],
    ],
    [
      'one that starts after the last counted day',
      {newAccounts: [], laterAccounts: [from('B', '2026-10-15')]},
      [],
    ],
  ])('named as starting later: %s', (_kind, facts, named) => {
    const scope = {...reportScope('2026-10-01', '2026-10-31', ['A', 'B']), ...facts};
    expect(joinedInside(scope)).toEqual(
      scope.newAccounts.filter(({bankAccountId}) => named.includes(bankAccountId)),
    );
  });

  test('the data dates tell which chosen accounts join during a period, not those its data starts with', () => {
    const account = (bankAccountId: string, coveredFrom: string | null) => ({
      bankAccountId,
      source: 'file' as const,
      coveredFrom,
      coveredThrough: coveredFrom && '2026-11-02',
      ranges: [],
      balance: null,
    });
    const all = [account('A', '2024-03-05'), account('B', '2025-06-09'), account('C', null)];
    const long = {start: '2007-01-01', end: '2026-12-31'};
    expect(joinedDuring(all, undefined, long, TODAY)).toEqual([from('B', '2025-06-09')]);
    expect(joinedDuring(all, ['B', 'C'], long, TODAY)).toEqual([]);
    const year = {start: '2024-01-01', end: '2024-12-31'};
    expect(joinedDuring(all, undefined, year, TODAY)).toEqual([]);
    const late = [...all, account('D', '2026-11-05')];
    expect(joinedDuring(late, undefined, {start: '2026-11-01', end: '2026-11-30'}, TODAY)).toEqual(
      [],
    );
    expect(joinedDuring(all, undefined, {start: '2026-01-01', end: '2026-12-31'}, TODAY)).toEqual(
      [],
    );
  });
});
