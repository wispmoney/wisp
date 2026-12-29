import {describe, expect, test} from 'vitest';

import {
  type ScopeNotes,
  leaveOutWords,
  listedMissingDays,
  listedNewAccounts,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
  missingDaysWords,
  newAccountsWords,
  reachableMissingDays,
  startedInWindow,
} from '../../src/features/banking/utils/scope-notes';

const TODAY = '2026-11-12';
const NONE: ScopeNotes = {chosen: undefined, behind: [], others: ['Current'], outOfDate: []};
const late = (bankAccountId: string) => ({bankAccountId, coveredThrough: '2026-11-02'});
const old = (bankAccountId: string, coveredThrough = '2026-08-31') => ({
  bankAccountId,
  coveredThrough,
});
const empty = (bankAccountId: string) => ({bankAccountId, coveredThrough: null});
const same = (id: string) => id;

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
    expect(missingDaysWords([one], same, {today: TODAY})).toBe(
      'Savings has no data for 5\u00a0–\u00a06\u00a0Oct',
    );
    expect(missingDaysWords([one, later], same, {today: TODAY})).toBe(
      'Savings has no data for some days',
    );
    expect(missingDaysWords([one, later, other], same, {today: TODAY})).toBe(
      '2 accounts have no data for some days',
    );
    expect(listedMissingDays([one, later, other], same, {today: TODAY})).toEqual([
      {id: 'Savings', name: 'Savings', detail: '5\u00a0–\u00a06\u00a0Oct, 9\u00a0Oct'},
      {id: 'Card', name: 'Card', detail: '6\u00a0Oct'},
    ]);
  });

  test('days in another year say which one', () => {
    const lastYear = run('Savings', '2025-10-05');
    const overNewYear = run('Card', '2025-12-30', '2026-01-02');
    const today = {today: TODAY};
    expect(missingDaysWords([lastYear], same, today)).toBe(
      'Savings has no data for 5\u00a0Oct\u00a02025',
    );
    expect(missingDaysWords([lastYear, other], same, {...today, on: '2025-10-05'})).toBe(
      '2 accounts have no data for 5\u00a0Oct\u00a02025',
    );
    expect(
      listedMissingDays([lastYear, one, overNewYear], same, today).map(({detail}) => detail),
    ).toEqual([
      '5\u00a0Oct\u00a02025, 5\u00a0–\u00a06\u00a0Oct',
      '30\u00a0Dec\u00a02025\u00a0– 2\u00a0Jan\u00a02026',
    ]);
  });

  test('about one day, it says that day, which its list leaves out', () => {
    const on = '2026-10-06';
    expect(missingDaysWords([one, other], same, {on, today: TODAY})).toBe(
      '2 accounts have no data for 6\u00a0Oct',
    );
    expect(listedMissingDays([one, other], same, {on, today: TODAY})).toEqual([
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
    };
    const behind = {
      bankAccountId: 'Savings',
      source: 'file' as const,
      coveredFrom: '2026-09-01',
      coveredThrough: '2026-10-08',
      ranges: [{from: '2026-09-01', to: '2026-10-08'}],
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
    expect(newAccountsWords([savings], same, TODAY)).toBe('Savings counts from 6\u00a0Oct');
    expect(newAccountsWords([savings, card], same, TODAY)).toBe(
      '2 accounts count from a later date',
    );
    expect(listedNewAccounts([savings, card], same, TODAY)).toEqual([
      {id: 'Savings', name: 'Savings', detail: 'Counts from 6\u00a0Oct'},
      {id: 'Card', name: 'Card', detail: 'Counts from 10\u00a0Dec\u00a02025'},
    ]);
  });
});
