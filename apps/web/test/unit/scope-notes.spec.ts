import {describe, expect, test} from 'vitest';

import {
  type ScopeNotes,
  listedNewAccounts,
  missingDataGroups,
  missingDataOf,
  missingDataTitle,
  newAccountsWords,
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
    ['one account behind', {behind: [late('Savings')]}, 'Savings has no data after 2 Nov'],
    [
      'every account equally behind',
      {behind: [late('Savings'), late('Current')], others: []},
      undefined,
    ],
    ['one old account', {outOfDate: [old('Card')]}, 'Card has no data after 31 Aug'],
    [
      'a last day in an earlier year',
      {outOfDate: [old('Card', '2025-08-31')]},
      'Card has no data after 31 Aug 2025',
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
        title: 'Your totals stop at 2 Nov',
        accounts: ['Savings: No data after 2 Nov', 'Bills: No data after 2 Nov'],
        note: undefined,
        action: 'Leave them out',
      },
      {
        title: 'No data for over a month',
        accounts: ['Card: No data after 31 Aug', 'Joint: No data after 31 Aug 2025'],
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

describe('the note on accounts that joined later', () => {
  const savings = {bankAccountId: 'Savings', coveredFrom: '2026-10-06'};
  const card = {bankAccountId: 'Card', coveredFrom: '2025-12-10'};

  test('names one account, and counts several, which its list names with their first day', () => {
    expect(newAccountsWords([savings], same, TODAY)).toBe('Savings counts from 6 Oct');
    expect(newAccountsWords([savings, card], same, TODAY)).toBe(
      '2 accounts count from a later date',
    );
    expect(listedNewAccounts([savings, card], same, TODAY)).toEqual([
      {id: 'Savings', name: 'Savings', detail: 'Counts from 6 Oct'},
      {id: 'Card', name: 'Card', detail: 'Counts from 10 Dec 2025'},
    ]);
  });
});
