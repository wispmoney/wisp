import {BANK_IMPORT_ERROR_CODES, type BankImportError} from '@wisp/contracts';
import {expect, test, vi} from 'vitest';

import {isApiServerError} from '../../src/features/file-import/utils/import-availability';
import {
  formatDateRange,
  nameEndsWithCurrency,
  removeDescription,
} from '../../src/features/file-import/utils/import-format';
import {
  dateExampleInWords,
  mappingFacts,
} from '../../src/features/file-import/utils/layout-mapping';
import {
  type ShownFailure,
  describeRefusal,
  failureMark,
  problemWords,
  refuseUnread,
  toBankImportError,
} from '../../src/features/file-import/utils/refusal-copy';
import {HttpError, NetworkError} from '../../src/utils/api';

const refusal = (fields: Partial<BankImportError>): BankImportError => ({
  statusCode: 422,
  message: 'Refused.',
  code: 'parse_failed',
  file: null,
  ...fields,
});

const said = (
  fields: Partial<BankImportError>,
  names: readonly string[],
  {mapper = false, kept = null}: {mapper?: boolean; kept?: 'files' | 'names' | null} = {},
) => problemWords(describeRefusal(refusal(fields), {mapper}) as ShownFailure, names, kept);

test('a refusal names its file, says what became of every file and what is still there', () => {
  const april = 'statement-april.xml';
  const march = 'statement-march.xml';
  expect(said({file: 1}, [april])).toEqual({
    title: "This file couldn't be read",
    file: april,
    count: 1,
    text: 'It may be incomplete or protected with a password. Download it again from your bank. Nothing was imported.',
    code: null,
  });
  expect(said({file: 2}, [april, march])).toMatchObject({
    file: march,
    text: 'It may be incomplete or protected with a password. Download it again from your bank. Neither file was imported. You can import the other one without it.',
  });
  expect(said({file: 2}, [april, march, 'statement-may.xml'])).toMatchObject({
    file: march,
    text: 'It may be incomplete or protected with a password. Download it again from your bank. None of the 3 files was imported. You can import the other 2 without it.',
  });
  expect(said({code: 'account_busy'}, [april], {kept: 'files'})).toMatchObject({
    title: 'This bank is syncing right now',
    text: 'Try again in a moment. Nothing was imported. Your file is still chosen.',
  });
  expect(said({code: 'import_busy'}, [april, march], {kept: 'names'})).toMatchObject({
    title: 'Wisp is busy right now',
    text: 'Try again in a moment. Nothing was imported. The account names are still here.',
  });
  expect(said({code: 'drop_too_large'}, [april, march])).toMatchObject({
    title: 'These files are too large together',
    file: null,
    count: 2,
    text: 'One import can be at most 25 MB. Import them in smaller batches. Nothing was imported.',
  });
  expect(said({code: 'too_many_files'}, [april, march])).toMatchObject({
    title: 'Too many files at once',
    text: 'One import can hold 20 files. Import them in smaller batches. Nothing was imported.',
  });
  expect(said({code: 'too_many_files', file: 1}, ['statements.zip'])).toMatchObject({
    title: 'This archive holds too many statements',
    text: 'One archive can hold 500 statements. Split it into smaller archives. Nothing was imported.',
  });
});

test('a lost connection says what is still chosen, and whether the import may have gone through', () => {
  vi.stubGlobal('navigator', {onLine: true});
  const lost = {kind: 'failed', error: new NetworkError(), failedAt: 0, toasted: false} as const;
  expect(problemWords(lost, ['a.csv'], 'files')).toMatchObject({
    title: "Couldn't import this file",
    text: 'The connection was lost. Nothing was imported. Your file is still chosen. Try again in a moment.',
    code: 'No response',
  });
  expect(problemWords(lost, ['a.csv', 'b.csv'], 'names')).toMatchObject({
    title: "Couldn't import these files",
    text: 'The connection was lost. The account names are still here. Try again in a moment.',
  });
  expect(problemWords({...lost, mayHaveArrived: true}, ['a.csv'], 'names')).toMatchObject({
    title: 'The connection was lost',
    text: 'The import may have gone through. The account names are still here. Try again to find out.',
  });
  const broken = {
    kind: 'failed',
    error: new HttpError(500, 'Error'),
    failedAt: 0,
    toasted: false,
  } as const;
  expect(problemWords(broken, ['a.csv'], 'files').text).toBe(
    'Something went wrong while reading this file. Nothing was imported. Your file is still chosen. Try again in a moment.',
  );
});

test('a failure is marked with the moment it happened', () => {
  const failedAt = new Date(2026, 9, 1, 14, 2).getTime();
  const lost = {kind: 'failed', error: new NetworkError(), failedAt, toasted: false} as const;
  expect(failureMark(lost, 'No response')).toBe('No response · 1 Oct, 14:02');
  expect(failureMark(lost, null)).toBe(false);
});

test('a table in no layout Wisp knows is offered to have its columns worked out, only while that is on', () => {
  const sends =
    'This sends the column names and a sample of rows, with letters and digits replaced, to an AI service.';
  const on = {mapper: true, kept: 'files'} as const;
  expect(describeRefusal(refusal({code: 'layout_unknown', file: 2}), {mapper: true})).toMatchObject(
    {mapFile: 2},
  );
  expect(said({code: 'layout_unknown', file: 1}, ['export.csv'], on)).toMatchObject({
    title: "This file's layout isn't known yet",
    text: `Wisp can still work out the columns. ${sends} Nothing was imported.`,
  });
  expect(
    said({code: 'layout_not_recognized', file: 1, layout: 'ing-nl'}, ['a.csv'], on),
  ).toMatchObject({
    title: "This file doesn't look the way ING's exports usually do",
    text: `Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. You can also work out the columns. ${sends} Nothing was imported.`,
  });
  const other =
    'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.';
  expect(said({code: 'layout_unknown', file: 1}, ['export.csv']).text).toBe(other);
  expect(said({code: 'layout_not_mappable', file: 1}, ['a.csv'], {mapper: true}).text).toBe(other);
  for (const code of ['layout_unknown', 'layout_not_recognized'] as const)
    expect(describeRefusal(refusal({code, file: 1}))).toMatchObject({mapFile: null});
  expect(
    describeRefusal(refusal({code: 'layout_not_mappable', file: 1}), {mapper: true}),
  ).toMatchObject({mapFile: null});
  expect(describeRefusal(refusal({code: 'mapper_unavailable', file: 1}), {mapper: true})).toEqual(
    expect.objectContaining({title: "Can't work out columns right now", mapFile: 1}),
  );
});

test('every refusal has a title without a full stop, then says once that nothing was imported', () => {
  for (const code of BANK_IMPORT_ERROR_CODES) {
    const {title, text} = said({code}, []);
    expect(title, code).toMatch(/[^.]$/);
    expect(text.split('Nothing was imported.'), code).toEqual([expect.stringMatching(/\.\s$/), '']);
  }
});

test('a choice of files too large for one drop is refused before uploading, as the API would', () => {
  const MB = 1024 * 1024;
  const sized = (...megabytes: number[]) => megabytes.map((size) => ({size: size * MB}));
  expect(refuseUnread(sized(10, 10, 5))).toBeNull();
  expect(refuseUnread(Array.from({length: 20}, () => ({size: 1})))).toBeNull();
  expect(refuseUnread(sized(10, 10, 5).concat({size: 1}))).toMatchObject({
    code: 'drop_too_large',
    file: null,
  });
  expect(refuseUnread(sized(1).concat({size: 10 * MB + 1}))).toMatchObject({
    code: 'file_too_large',
    file: 2,
  });
  expect(refuseUnread(Array.from({length: 21}, () => ({size: 1})))).toMatchObject({
    code: 'too_many_files',
  });
  expect(refuseUnread([{size: 1}, {size: 0}])).toMatchObject({code: 'file_empty', file: 2});
});

test('an account question asks, unless it has nothing to ask', () => {
  const questions = [
    {
      bank: 'Example Bank',
      currency: 'EUR',
      candidates: [
        {
          bankAccountId: '00000000-0000-4000-8000-000000000301',
          name: 'Everyday',
          details: null,
          alias: null,
          cashAccountType: null,
          maskedIdentifier: null,
          currency: 'EUR',
          bankName: 'Example Bank',
          imported: false,
        },
      ],
      newAccount: true,
      layoutPreview: null,
    },
  ];
  expect(
    describeRefusal(refusal({code: 'target_account_unconfirmed', accountQuestions: questions})),
  ).toEqual({kind: 'question', code: 'target_account_unconfirmed', questions});
  expect(
    describeRefusal(refusal({code: 'ambiguous_target_account', accountQuestions: []})),
  ).toMatchObject({
    kind: 'refused',
    title: 'This file fits more than one account',
    description: 'More than one of your accounts has the account number this file names.',
  });
});

test('only typed refusals and a proxy size limit count as refusals', () => {
  expect(toBankImportError(422, refusal({code: 'too_many_rows'}))?.code).toBe('too_many_rows');
  expect(toBankImportError(413, {message: 'Request Entity Too Large'})?.code).toBe(
    'drop_too_large',
  );
  expect(toBankImportError(400, {message: 'Choose at least one file to import.'})).toBeNull();
  expect(toBankImportError(422, {code: 'something_new'})).toBeNull();
});

test("a server error shows the import route is there only when the API's own error body answers it", () => {
  for (const [status, body, fromApi] of [
    [500, {statusCode: 500, message: 'Internal server error'}, true],
    [503, {statusCode: 503, message: '', code: 'import_busy'}, true],
    [502, undefined, false],
    [502, {statusCode: 502}, false],
    [502, {statusCode: 500, message: 'Internal server error'}, false],
    [404, {statusCode: 404, message: 'Not Found'}, false],
  ] as const)
    expect(isApiServerError(status, body), `${status} ${JSON.stringify(body)}`).toBe(fromApi);
});

test('the date range names the year once when both dates share it', () => {
  expect(formatDateRange('2026-05-01', '2026-10-30')).toBe('1 May – 30 Oct 2026');
  expect(formatDateRange('2025-12-01', '2026-01-31')).toBe('1 Dec 2025 – 31 Jan 2026');
  expect(formatDateRange('2026-05-01', '2026-05-01')).toBe('1 May 2026');
  expect(formatDateRange(null, null)).toBeNull();
});

test('removing an import says what goes and names each account that goes with it', () => {
  const account = (name: string, removedWithImport: boolean) => ({
    id: `id-${name}`,
    name,
    currency: 'EUR',
    created: removedWithImport,
    removedWithImport,
  });
  const nameOf = ({name}: {name: string | null}) => name!;
  expect(
    removeDescription(
      {rowsAdded: 212, accounts: [account('Example Current', false)]},
      {intoSyncedAccount: true, nameOf},
    ),
  ).toBe(
    'This removes the 212 transactions it added. Any that bank sync has picked up since then are kept.',
  );
  expect(
    removeDescription(
      {rowsAdded: 1, accounts: [account('Example Card', true), account('Example Current', false)]},
      {intoSyncedAccount: false, nameOf},
    ),
  ).toBe('This removes the transaction it added. Example Card is removed with it.');
  expect(
    removeDescription(
      {
        rowsAdded: 0,
        accounts: [
          account('Example Card', true),
          account('Example Savings', true),
          account('Example Loan', true),
        ],
      },
      {intoSyncedAccount: false, nameOf},
    ),
  ).toBe(
    'It added no transactions, so none are removed. Example Card, Example Savings and Example Loan are removed with it.',
  );
  const reminded = ({name}: {name: string | null}) => name !== 'Example Loan';
  expect(
    removeDescription(
      {rowsAdded: 1, accounts: [account('Example Card', true), account('Example Loan', false)]},
      {intoSyncedAccount: false, nameOf, remindedOf: reminded},
    ),
  ).toBe(
    'This removes the transaction it added. Example Card and its monthly import reminder are removed with it.',
  );
  expect(
    removeDescription(
      {
        rowsAdded: 0,
        accounts: [
          account('Example Card', true),
          account('Example Savings', true),
          account('Example Loan', true),
        ],
      },
      {intoSyncedAccount: false, nameOf, remindedOf: reminded},
    ),
  ).toBe(
    'It added no transactions, so none are removed. Example Card, Example Savings and Example Loan are removed with it. ' +
      'The monthly import reminders for Example Card and Example Savings stop too.',
  );
});

test("an account name ends with its currency only as the name's last whole word", () => {
  for (const name of ['Example Card EUR', 'Example Card · eur', 'Example-EUR ', 'EUR'])
    expect(nameEndsWithCurrency(name, 'EUR'), name).toBe(true);
  for (const name of ['Example Card · EUR', 'Example Card', 'Example CardEUR', 'EUR savings'])
    expect(nameEndsWithCurrency(name, 'USD'), name).toBe(false);
  for (const name of [
    'Example CardEUR',
    'Savings 2EUR',
    'Cafe\u0301EUR',
    'EUR savings',
    'EUR account',
  ])
    expect(nameEndsWithCurrency(name, 'EUR'), name).toBe(false);
});

test('a proposed layout in words names the rows a payer or payee column is read on', () => {
  const column = (
    field: 'date' | 'amount' | 'counterparty' | 'counterpartyAccount',
    at: number,
  ) => ({
    field,
    column: at,
    header: null,
  });
  expect(
    mappingFacts({
      columns: [
        column('date', 1),
        column('amount', 2),
        {...column('counterparty', 3), onlyFor: 'moneyIn'},
        {...column('counterparty', 5), onlyFor: 'moneyOut'},
        column('counterpartyAccount', 6),
      ],
      amount: 'signed',
      direction: null,
      balance: null,
      accountLine: null,
      dateFormat: 'DD.MM.YYYY',
    }),
  ).toEqual([
    ['Date', 'Column 1'],
    ['Amount', 'Column 2 · negative for money out'],
    ['Name on money in', 'Column 3'],
    ['Name on money out', 'Column 5'],
    ['Their account', 'Column 6'],
    ['Dates', 'Written DD.MM.YYYY'],
  ]);
});

test('a proposed layout in words says when positive amounts are money out', () => {
  expect(
    mappingFacts({
      columns: [{field: 'amount', column: 7, header: 'Belopp'}],
      amount: 'positiveOut',
      direction: null,
      balance: null,
      accountLine: null,
      dateFormat: 'YYYY-MM-DD',
    }),
  ).toEqual([
    ['Amount', 'Column 7 "Belopp" · positive for money out'],
    ['Dates', 'Written YYYY-MM-DD'],
  ]);
});

test('a date in the file is shown as written, but an Excel day number only as the date it was read as', () => {
  expect(dateExampleInWords({written: '03/04/2026', date: '2026-04-03'})).toEqual({
    written: '03/04/2026',
    read: '3 April 2026',
  });
  for (const written of ['46115', '46115.5'])
    expect(dateExampleInWords({written, date: '2026-04-03'}), written).toEqual({
      written: null,
      read: '3 April 2026',
    });
  expect(dateExampleInWords({written: '260403', date: '2026-04-03'}).written).toBe('260403');
});
