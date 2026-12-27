import type {BankImportLayoutColumn, BankImportLayoutMapping} from '@wisp/contracts';
import {BANK_IMPORT_DATE_FORMATS} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {
  chooseUse,
  correctionOf,
  draftOf,
  draftProblem,
  shownUse,
} from '../../src/features/file-import/utils/columns-draft';
import {dateExampleInWords, readExample} from '../../src/features/file-import/utils/written-dates';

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
    expect(draftProblem(draftOf(sent), null)).toBeNull();
  });
});

test('a use is taken from the column that had it, except a description', () => {
  let draft = chooseUse(draftOf(SIGNED), 4, 'counterparty');
  expect([shownUse(draft, 3), shownUse(draft, 4)]).toEqual(['', 'counterparty']);
  draft = chooseUse(chooseUse(draft, 5, 'description'), 6, 'description');
  expect([shownUse(draft, 5), shownUse(draft, 6)]).toEqual(['description', 'description']);
});

test('two amount columns replace the one with the amount, and the other way round', () => {
  let draft = chooseUse(draftOf(SIGNED), 5, 'moneyOut');
  expect(shownUse(draft, 2)).toBe('');
  expect(draftProblem(draft, null)).toBe('Choose the money out and money in columns.');
  draft = chooseUse(draft, 6, 'moneyIn');
  expect(correctionOf(draft, null)).toMatchObject({amount: 'debitCredit', direction: null});
  expect(draftProblem(draft, null)).toBeNull();
  draft = chooseUse(draft, 2, 'amount');
  expect([shownUse(draft, 5), shownUse(draft, 6)]).toEqual(['', '']);
  expect(correctionOf(draft, null).amount).toBe('signed');
});

test('an account column replaces the account line, which comes back once that column is let go', () => {
  const draft = chooseUse(draftOf({...SIGNED, accountLine: 2}), 4, 'account');
  expect(correctionOf(draft, 2).accountLine).toBeNull();
  expect(correctionOf(chooseUse(draft, 4, ''), 2).accountLine).toBe(2);
});

test('the balance side goes only with a balance column', () => {
  const draft = draftOf(
    mapping([used('date', 1), used('amount', 2), used('balance', 3)], {balance: 'after'}),
  );
  expect(correctionOf(chooseUse(draft, 3, ''), null).balance).toBeNull();
});

test('pending rows stay marked in a date column while it holds a date', () => {
  const draft = draftOf(mapping([used('date', 1), used('pending', 1), used('amount', 2)]));
  expect(correctionOf(chooseUse(draft, 1, 'valueDate'), null).columns).toEqual([
    used('valueDate', 1),
    used('pending', 1),
    used('amount', 2),
  ]);
  expect(correctionOf(chooseUse(draft, 1, 'description'), null).columns).toEqual([
    used('description', 1),
    used('amount', 2),
  ]);
});

test('says what is missing before anything is sent', () => {
  const draft = draftOf(SIGNED);
  const problem = (next: typeof draft, misfit: string | null = null) => draftProblem(next, misfit);
  const direction = chooseUse(draft, 4, 'direction');
  expect([
    problem(chooseUse(draft, 1, '')),
    problem(chooseUse(draft, 2, '')),
    problem(direction),
    problem({...direction, words: {moneyOut: 'Af', moneyIn: ' Af '}}),
    problem(chooseUse(direction, 2, '')),
    problem(chooseUse(draft, 4, 'counterparty:moneyIn')),
    problem(chooseUse(draft, 4, 'balance')),
    problem(draft, '25/04/2026'),
  ]).toEqual([
    'Choose the column with the date.',
    'Choose the column with the amount.',
    'Enter the words that mean money out and money in.',
    'Enter two different words for money out and money in.',
    'Choose the amount column and the column that says whether money went out or came in.',
    'Choose a column for "Name on money out" too.',
    'Choose whether the balance is the one after or before each row.',
    "25/04/2026 doesn't fit this date order.",
  ]);
});

const KNOWN = {written: '02.03.2026', date: '2026-03-02'};
const WRITTEN: Record<(typeof BANK_IMPORT_DATE_FORMATS)[number], string> = {
  'YYYY-MM-DD': '2026-04-03',
  YYYYMMDD: '20260403',
  'DD-MM-YYYY': '03-04-2026',
  'DD/MM/YYYY': '3/4/2026',
  'MM/DD/YYYY': '04/03/2026',
  'DD.MM.YYYY': '03.04.2026 10:15',
  'YYYY/MM/DD': '2026/04/03',
  'DD-MM-YY': '03-04-26',
  'DD/MM/YY': '03/04/26',
  'MM/DD/YY': '4/3/26',
  'DD.MM.YY': '03.04.26',
  'DD MMM YYYY': '03-Apr-2026',
  'DD MMM YY': '3 Apr 26',
  'YYYY.MM.DD': '2026.04.03.',
};

test.each(BANK_IMPORT_DATE_FORMATS)('reads a date written %s', (dateFormat) => {
  expect(readExample(WRITTEN[dateFormat], dateFormat, KNOWN)).toEqual({
    written: WRITTEN[dateFormat],
    read: '3 April 2026',
    fits: true,
  });
});

test('a date in another order does not fit, and a word that is no date says nothing', () => {
  expect(readExample('25/04/2026', 'MM/DD/YYYY', KNOWN)).toMatchObject({read: null, fits: false});
  expect(readExample('2026-04-03', 'DD.MM.YYYY', KNOWN)).toMatchObject({read: null, fits: false});
  expect(readExample('offen', 'DD.MM.YYYY', KNOWN)).toMatchObject({read: null, fits: true});
  expect(readExample('14 Sept 2026', 'DD MMM YYYY', KNOWN).read).toBe('14 September 2026');
});

test("an Excel day count is shown as its date only, counted from the workbook's known one", () => {
  const workbook = {written: '46083', date: '2026-03-02'};
  const read = (example: string, known = workbook) => readExample(example, 'DD.MM.YYYY', known);
  expect(dateExampleInWords(workbook)).toEqual({written: null, read: '2 March 2026', fits: true});
  expect(dateExampleInWords(KNOWN).written).toBe('02.03.2026');
  expect(read('46115.5')).toEqual({written: null, read: '3 April 2026', fits: true});
  expect(read('46115', KNOWN)).toEqual({written: null, read: null, fits: true});
});
