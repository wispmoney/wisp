import type {BankImportLayoutColumn, BankImportLayoutMapping} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {
  choicesFor,
  chooseUse,
  chosenFor,
  correctionOf,
  draftOf,
  draftProblem,
} from '../../src/features/file-import/utils/columns-draft';
import {readDate} from '../../src/features/file-import/utils/written-dates';
import {dayCount} from '../data/bank-import-layout-proposal.data';

const used = (
  field: BankImportLayoutColumn['field'],
  column: number,
  onlyFor?: BankImportLayoutColumn['onlyFor'],
) => ({field, column, ...(onlyFor ? {onlyFor} : {})});

const mapping = (
  columns: ReturnType<typeof used>[],
  fields: Partial<BankImportLayoutMapping> = {},
): BankImportLayoutMapping => ({
  columns: columns.map((column) => ({...column, header: null})),
  amount: 'signed',
  direction: null,
  balance: null,
  accountLine: null,
  dateFormat: 'DD.MM.YYYY',
  ...fields,
});

const SIGNED = mapping([used('date', 1), used('amount', 2), used('counterparty', 3)]);

describe('columns turned into choices and back', () => {
  test.each<[string, BankImportLayoutMapping]>([
    ['a minus for money out', SIGNED],
    ['a minus for money in', {...SIGNED, amount: 'positiveOut'}],
    [
      'a column that says which way',
      mapping([used('date', 1), used('amount', 2), used('direction', 3)], {
        amount: 'direction',
        direction: {moneyOut: 'Af', moneyIn: 'Bij'},
      }),
    ],
    [
      'two amount columns, a balance and the account above the table',
      mapping([used('date', 1), used('moneyOut', 5), used('moneyIn', 4), used('balance', 6)], {
        amount: 'debitCredit',
        balance: 'before',
        accountLine: 2,
      }),
    ],
    [
      'names per direction, and descriptions in their order',
      mapping([
        used('date', 1),
        used('amount', 2),
        used('counterparty', 3, 'moneyIn'),
        used('counterparty', 4, 'moneyOut'),
        used('description', 8),
        used('description', 6),
      ]),
    ],
    [
      'pending rows marked in the date column',
      mapping([used('date', 1), used('pending', 1), used('amount', 2)]),
    ],
  ])('stay the same: %s', (_name, sent) => {
    const {columns, ...rest} = sent;
    const withoutHeaders = columns.map(({header: _header, ...column}) => column);
    expect(correctionOf(draftOf(sent), sent.accountLine)).toEqual({
      ...rest,
      columns: withoutHeaders,
    });
    expect(draftProblem(draftOf(sent))).toBeNull();
  });
});

test('a use is taken from the column that had it, except a description', () => {
  let draft = chooseUse(draftOf(SIGNED), 4, ['counterparty']);
  expect([chosenFor(draft, 3), chosenFor(draft, 4)]).toEqual([[], ['counterparty']]);
  draft = chooseUse(chooseUse(draft, 5, ['description']), 6, ['description']);
  expect([chosenFor(draft, 5), chosenFor(draft, 6)]).toEqual([['description'], ['description']]);
});

test('two amount columns replace the one with the amount, and the other way round', () => {
  let draft = chooseUse(draftOf(SIGNED), 5, ['moneyOut']);
  expect(chosenFor(draft, 2)).toEqual([]);
  expect(draftProblem(draft)).toBe('Choose the money out and money in columns.');
  draft = chooseUse(draft, 6, ['moneyIn']);
  expect(correctionOf(draft, null)).toMatchObject({amount: 'debitCredit', direction: null});
  expect(draftProblem(draft)).toBeNull();
  draft = chooseUse(draft, 2, ['amount']);
  expect([chosenFor(draft, 5), chosenFor(draft, 6)]).toEqual([[], []]);
  expect(correctionOf(draft, null).amount).toBe('signed');
});

test('an account column replaces the account line, which comes back once that column is let go', () => {
  const draft = chooseUse(draftOf({...SIGNED, accountLine: 2}), 4, ['account']);
  expect(correctionOf(draft, 2).accountLine).toBeNull();
  expect(correctionOf(chooseUse(draft, 4, []), 2).accountLine).toBe(2);
});

test('the balance side goes only with a balance column', () => {
  const draft = draftOf(
    mapping([used('date', 1), used('amount', 2), used('balance', 3)], {balance: 'after'}),
  );
  expect(correctionOf(chooseUse(draft, 3, []), null).balance).toBeNull();
});

test('a date column marks pending rows only while its choice says so', () => {
  const proposed = mapping([used('date', 1), used('pending', 1), used('amount', 2)]);
  const draft = draftOf(proposed);
  const pendingOf = (next: typeof draft) =>
    correctionOf(next, null).columns.filter(({field}) => field === 'pending');
  expect(chosenFor(draft, 1)).toEqual(['date', 'pending']);
  const letGo = chooseUse(draft, 1, ['description']);
  expect(pendingOf(letGo)).toEqual([]);
  const labels = choicesFor(proposed, letGo, 1).map(({label}) => label);
  expect(labels).toEqual(expect.arrayContaining(['Date and pending', 'Value date and pending']));
  expect(correctionOf(chooseUse(letGo, 1, ['date', 'pending']), null)).toEqual(
    correctionOf(draft, null),
  );
  expect(pendingOf(chooseUse(draft, 1, ['date']))).toEqual([]);
  expect(pendingOf(chooseUse(draftOf(SIGNED), 1, ['date', 'pending']))).toEqual([
    used('pending', 1),
  ]);
});

test('a column keeps the two things it came with among its choices, and other columns are offered one', () => {
  const proposed = mapping([
    used('date', 1),
    used('amount', 2),
    used('counterparty', 3),
    used('description', 3),
  ]);
  const both = 'Name and description';
  const letGo = chooseUse(draftOf(proposed), 3, ['counterparty']);
  const labels = (column: number) => choicesFor(proposed, letGo, column).map(({label}) => label);
  expect(labels(3)).toContain(both);
  expect(labels(2)).not.toContain(both);
  expect(chooseUse(letGo, 3, ['counterparty', 'description']).used).toEqual(draftOf(proposed).used);
});

test('says what is missing before anything is sent', () => {
  const draft = draftOf(SIGNED);
  const problem = draftProblem;
  const twice = draftOf(
    mapping([used('date', 1), used('amount', 2), used('balance', 2)], {balance: 'after'}),
  );
  const direction = chooseUse(draft, 4, ['direction']);
  expect([
    problem(chooseUse(draft, 1, [])),
    problem(chooseUse(draft, 2, [])),
    problem(direction),
    problem({...direction, words: {moneyOut: 'Af', moneyIn: ' Af '}}),
    problem(chooseUse(direction, 2, [])),
    problem(chooseUse(draft, 4, ['counterparty:moneyIn'])),
    problem(chooseUse(draft, 4, ['balance'])),
    problem(twice),
  ]).toEqual([
    'Choose the column with the date.',
    'Choose the column with the amount.',
    'Enter the words that mean money out and money in.',
    'Enter two different words for money out and money in.',
    'Choose the amount column and the column that says whether money went out or came in.',
    'Choose a column for "Name on money out" too.',
    'Choose whether the balance is the one after or before each row.',
    'Column 2 is chosen twice. Choose one thing for each column.',
  ]);
});

test('a date is said as its format reads it, and one the format cannot read does not fit', () => {
  const cell = {
    written: '03/04/2026',
    hasDigits: true,
    readAs: {'DD/MM/YYYY': '2026-04-03', 'MM/DD/YYYY': '2026-03-04'},
    isDayCount: false,
  };
  expect(readDate(cell, 'MM/DD/YYYY')).toEqual({
    written: '03/04/2026',
    read: '4 March 2026',
    fits: true,
  });
  expect(readDate(cell, 'YYYY-MM-DD')).toMatchObject({read: null, fits: false});
  const word = {written: 'offen', hasDigits: false, readAs: {}, isDayCount: false};
  expect(readDate(word, 'DD.MM.YYYY')).toEqual({written: 'offen', read: null, fits: true});
});

test('a day count is shown as its date only, also under a heading that names no date', () => {
  const cell = {written: '46083', hasDigits: true, ...dayCount('2026-03-02')};
  const asDate = {written: null, read: '2 March 2026', fits: true};
  expect(readDate(cell, 'DD.MM.YYYY')).toEqual(asDate);
  expect(readDate({...cell, isDayCount: false}, 'DD.MM.YYYY')).toEqual(asDate);
});
