import {describe, expect, test} from 'vitest';

import {
  type NoteLine,
  type ScopeNotes,
  heldBackNote,
  listedAccounts,
  listedNewAccounts,
  missingDataWords,
  newAccountsWords,
  noteLines,
} from '../../src/features/banking/utils/scope-notes';

const TODAY = '2026-11-12';
const NONE: ScopeNotes = {
  chosen: undefined,
  through: '2026-11-02',
  behind: [],
  others: ['Current'],
  outOfDate: [],
};
const old = (bankAccountId: string, coveredThrough = '2026-08-31') => ({
  bankAccountId,
  coveredThrough,
});
const empty = (bankAccountId: string) => ({bankAccountId, coveredThrough: null});
const same = (id: string) => id;

const said = (line: NoteLine) => {
  if (line.kind === 'chosen') return line.accounts.join(', ');
  const {title, effect, leaveOut} = missingDataWords(line, same, TODAY);
  return [title, effect, leaveOut].filter(Boolean).join(' | ');
};
const linesOf = (notes: Partial<ScopeNotes>) => noteLines({...NONE, ...notes}).map(said);

const COUNTS = 'Their transactions still count.';

describe('the notes above a report', () => {
  test.each<[string, Partial<ScopeNotes>, string[]]>([
    ['nothing missing', {}, []],
    [
      'one account of a kind is named',
      {outOfDate: [old('Savings')]},
      ['Savings has no data after 31 Aug | Its transactions still count.'],
    ],
    [
      'a last day in an earlier year has its year',
      {outOfDate: [old('Savings', '2025-08-31')]},
      ['Savings has no data after 31 Aug 2025 | Its transactions still count.'],
    ],
    ['one account without any data', {outOfDate: [empty('Shared')]}, ['Shared has no data yet']],
    [
      'two out-of-date accounts',
      {outOfDate: [old('Savings'), old('Card')]},
      [`2 accounts have no recent data | ${COUNTS}`],
    ],
    [
      'one account holds the report back',
      {behind: ['Savings']},
      ['Savings has no data after 2 Nov | Leave out Savings'],
    ],
    [
      'two accounts hold the report back',
      {behind: ['Savings', 'Card']},
      ['2 accounts have no data after 2 Nov | Leave them out'],
    ],
    [
      'two kinds',
      {outOfDate: [old('Savings'), empty('Shared'), empty('Holiday')]},
      [
        'Savings has no data after 31 Aug | Its transactions still count.',
        '2 accounts have no data yet',
      ],
    ],
    [
      'three kinds share two lines',
      {behind: ['Savings'], outOfDate: [old('Card'), empty('Shared')]},
      ['Savings has no data after 2 Nov | Leave out Savings', '2 accounts have no recent data'],
    ],
    [
      'chosen accounts leave one line for what is missing',
      {
        chosen: ['Current', 'Savings', 'Bills', 'Card'],
        behind: ['Savings', 'Bills'],
        outOfDate: [old('Card')],
      },
      [
        'Current, Savings, Bills, Card',
        '3 accounts have no recent data | Leave out Savings and Bills',
      ],
    ],
    [
      'three of four accounts to leave out are counted',
      {
        chosen: ['Current', 'Savings', 'Bills', 'Joint', 'Card'],
        behind: ['Savings', 'Bills', 'Joint'],
        outOfDate: [old('Card')],
      },
      [
        'Current, Savings, Bills, Joint, Card',
        '4 accounts have no recent data | Leave out 3 of them',
      ],
    ],
  ])('%s', (_name, notes, lines) => {
    expect(linesOf(notes)).toEqual(lines);
  });

  test('a line for several accounts lists each by name with its last day', () => {
    const [line] = noteLines({
      ...NONE,
      chosen: undefined,
      behind: ['Savings'],
      outOfDate: [old('Card', '2025-08-31'), empty('Bills')],
    }).slice(1);
    expect(line.kind === 'mixed' && listedAccounts(line, same, TODAY)).toEqual([
      {id: 'Card', name: 'Card', detail: 'No data after 31 Aug 2025'},
      {id: 'Bills', name: 'Bills', detail: 'No data yet'},
    ]);
  });

  test('the list says which accounts can be left out when the button only counts them', () => {
    const [, line] = noteLines({
      ...NONE,
      chosen: ['Current', 'Savings', 'Bills', 'Joint', 'Card'],
      behind: ['Savings', 'Bills', 'Joint'],
      outOfDate: [old('Card')],
    });
    expect(
      line.kind === 'mixed' && listedAccounts(line, same, TODAY).map(({detail}) => detail),
    ).toEqual([
      'No data after 2 Nov, can be left out',
      'No data after 2 Nov, can be left out',
      'No data after 2 Nov, can be left out',
      'No data after 31 Aug',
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

const HELD: ScopeNotes = {...NONE, behind: ['Savings']};

test.each<[string, Partial<ScopeNotes>, string | undefined]>([
  ['one account', {}, 'Savings has no data after 2 Nov'],
  ['a day in an earlier year', {through: '2025-11-02'}, 'Savings has no data after 2 Nov 2025'],
  ['two accounts', {behind: ['Savings', 'Card']}, '2 accounts have no data after 2 Nov'],
  ['none', {behind: []}, undefined],
  ['every account equally', {others: []}, undefined],
])('names what holds a total back: %s', (_name, notes, words) => {
  expect(heldBackNote({...HELD, ...notes}, same, TODAY)).toBe(words);
});

test("an account's own details name what ends its line even when no account goes further", () => {
  const notes = {...HELD, others: []};
  expect(heldBackNote(notes, same, TODAY, {isOfOneAccount: true})).toBe(
    'Savings has no data after 2 Nov',
  );
});
