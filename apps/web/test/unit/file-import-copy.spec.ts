import {BANK_IMPORT_ERROR_CODES, type BankImportError} from '@wisp/contracts';
import {expect, test, vi} from 'vitest';

import {isApiServerError} from '../../src/features/file-import/utils/import-availability';
import {
  formatDateRange,
  nameEndsWithCurrency,
  removeDescription,
  summaryLine,
} from '../../src/features/file-import/utils/import-format';
import {mappingFacts, previewCopy} from '../../src/features/file-import/utils/layout-mapping';
import {
  type ShownFailure,
  describeRefusal,
  problemWords,
  refuseUnread,
  toBankImportError,
} from '../../src/features/file-import/utils/refusal-copy';
import {HttpError, NetworkError} from '../../src/utils/request-errors';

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

test('the line above the rows of a file says whether they are all of them', () => {
  expect(
    [
      {rowCount: 1, first: 1, last: 0},
      {rowCount: 2, first: 2, last: 0},
      {rowCount: 7, first: 5, last: 2},
      {rowCount: 1211, first: 5, last: 2},
    ].map(previewCopy),
  ).toEqual([
    'The only transaction in your file, as it would be imported.',
    'Both transactions in your file, as they would be imported.',
    'All 7 transactions in your file, as they would be imported.',
    'The first 5 and last 2 transactions in your file, as they would be imported.',
  ]);
});

test('a refusal names its file, says what became of every file and what is still there', () => {
  const april = 'statement-april.xml';
  const march = 'statement-march.xml';
  expect(said({file: 1}, [april])).toEqual({
    title: "Couldn't read this file",
    file: april,
    count: 1,
    text: 'It may be incomplete or protected with a password. Download it again from your bank. Nothing was imported.',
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
    text: 'Try again in a moment. Nothing was imported.',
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
    title: 'This zip file holds too many statements',
    text: 'One zip file can hold 500 statements. Split it into smaller ones. Nothing was imported.',
  });
});

test('a lost connection says what is still chosen, and whether the import may have gone through', () => {
  vi.stubGlobal('navigator', {onLine: true});
  const lost = {kind: 'failed', error: new NetworkError(), toasted: false} as const;
  expect(problemWords(lost, ['a.csv'], 'files')).toMatchObject({
    title: "Couldn't import this file",
    text: 'The connection was lost. Your file is still chosen. Try again in a moment.',
  });
  expect(problemWords(lost, ['a.csv', 'b.csv'], 'names')).toMatchObject({
    title: "Couldn't import these files",
    text: 'The connection was lost. Try again in a moment.',
  });
  expect(problemWords({...lost, mayHaveArrived: true}, ['a.csv'], 'names')).toMatchObject({
    title: 'The connection was lost',
    text: 'The import may have gone through. Try again to find out.',
  });
  const broken = {
    kind: 'failed',
    error: new HttpError(500, 'Error'),
    toasted: false,
  } as const;
  expect(problemWords(broken, ['a.csv'], 'files').text).toBe(
    'Your file is still chosen. Try again in a moment.',
  );
});

test('a table in no layout Wisp knows is offered to have its columns worked out, only while that is on', () => {
  const sends =
    'This sends the column names and a sample of rows, with letters and digits replaced, to an AI service.';
  const on = {mapper: true, kept: 'files'} as const;
  expect(describeRefusal(refusal({code: 'layout_unknown', file: 2}), {mapper: true})).toMatchObject(
    {mapFile: 2},
  );
  expect(said({code: 'layout_unknown', file: 1}, ['export.csv'], on)).toMatchObject({
    title: 'This file is new to Wisp',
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

test('the date range names a month or year only once, and no year for days in this year', () => {
  const today = '2026-11-12';
  expect(formatDateRange('2026-06-01', '2026-06-30', today)).toBe('1 – 30 Jun');
  expect(formatDateRange('2026-05-01', '2026-10-30', today)).toBe('1 May – 30 Oct');
  expect(formatDateRange('2025-05-01', '2025-10-30', today)).toBe('1 May – 30 Oct 2025');
  expect(formatDateRange('2025-12-01', '2026-01-31', today)).toBe('1 Dec 2025 – 31 Jan 2026');
  expect(formatDateRange('2026-05-01', '2026-05-01', today)).toBe('1 May');
  expect(formatDateRange(null, null, today)).toBeNull();
});

test('removing an import says how many transactions go', () => {
  expect(removeDescription({rowsAdded: 212}, {intoSyncedAccount: true})).toBe(
    "This deletes the 212 transactions it added, and any changes you made to them. Any that bank sync has picked up since then are kept. This can't be undone.",
  );
  expect(removeDescription({rowsAdded: 1}, {intoSyncedAccount: false})).toBe(
    "This deletes the transaction it added, and any changes you made to it. This can't be undone.",
  );
  expect(removeDescription({rowsAdded: 0}, {intoSyncedAccount: true})).toBe(
    "It added no transactions, so none are deleted. This can't be undone.",
  );
});

test('an import says in one line what it added, over how many calendar months', () => {
  const summary = {
    rowsAdded: 214,
    rowsAlreadyPresent: 0,
    rowsDoubtful: 0,
    dateFrom: '2026-08-31',
    dateTo: '2026-10-01',
  };
  expect(summaryLine(summary)).toBe('214 transactions from 3 months');
  expect(summaryLine({...summary, rowsAdded: 1, dateTo: '2026-08-31'})).toBe('1 transaction');
  expect(summaryLine({...summary, rowsAdded: 0, rowsAlreadyPresent: 4})).toBe(
    'Nothing new, 4 transactions already in Wisp',
  );
  expect(summaryLine({...summary, rowsAdded: 0, rowsDoubtful: 2})).toBe(
    'Nothing new until you answer',
  );
  expect(summaryLine({...summary, rowsAdded: 0})).toBe('Nothing new');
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
    ['Amount', 'Column 2\u00a0· negative for money out'],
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
    ['Amount', 'Column 7 "Belopp"\u00a0· positive for money out'],
    ['Dates', 'Written YYYY-MM-DD'],
  ]);
});
