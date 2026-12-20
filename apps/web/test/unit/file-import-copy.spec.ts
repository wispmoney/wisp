import {expect, test} from '@playwright/test';
import {BANK_IMPORT_ERROR_CODES, type BankImportError} from '@wisp/contracts';

import {isApiServerError} from '../../src/features/file-import/utils/import-availability';
import {
  formatDateRange,
  nameEndsWithCurrency,
  removeDescription,
} from '../../src/features/file-import/utils/import-format';
import {mappingInWords} from '../../src/features/file-import/utils/layout-mapping';
import {
  describeRefusal,
  refuseBySize,
  toBankImportError,
} from '../../src/features/file-import/utils/refusal-copy';

const refusal = (fields: Partial<BankImportError>): BankImportError => ({
  statusCode: 422,
  message: 'Refused.',
  code: 'parse_failed',
  file: null,
  ...fields,
});

test('a refusal names its file only among several, and always says nothing was imported', () => {
  const names = ['statement-april.xml', 'statement-march.xml'];
  expect(describeRefusal(refusal({file: 2}), names)).toEqual({
    kind: 'refused',
    code: 'parse_failed',
    title: "This file couldn't be read",
    description:
      "statement-march.xml: Something in it doesn't add up. Download it again from your bank and retry. Nothing was imported.",
    retry: false,
    mapFile: null,
  });
  for (const [file, fileNames] of [
    [1, ['statement-april.xml']],
    [null, names],
  ] as const) {
    expect(describeRefusal(refusal({file}), fileNames)).toMatchObject({
      description:
        "Something in it doesn't add up. Download it again from your bank and retry. Nothing was imported.",
    });
  }
  expect(describeRefusal(refusal({code: 'account_busy', statusCode: 409}), names)).toMatchObject({
    title: 'This bank is syncing right now',
    description: 'Try again in a moment. Nothing was imported.',
    retry: true,
  });
  expect(describeRefusal(refusal({code: 'import_busy', statusCode: 503}), names)).toMatchObject({
    title: 'Wisp is busy right now',
    description: 'Try again in a moment. Nothing was imported.',
    retry: true,
  });
  expect(describeRefusal(refusal({code: 'drop_too_large', statusCode: 413}), names)).toEqual({
    kind: 'refused',
    code: 'drop_too_large',
    title: 'These files are too large together',
    description:
      'One import can be at most 25 MB. Import them in smaller batches. Nothing was imported.',
    retry: false,
    mapFile: null,
  });
  expect(describeRefusal(refusal({code: 'too_many_files'}), names)).toMatchObject({
    title: 'Too many files at once',
    description:
      'One import can hold 20 files. Import them in smaller batches. Nothing was imported.',
  });
  expect(
    describeRefusal(refusal({code: 'too_many_files', file: 1}), ['statements.zip']),
  ).toMatchObject({
    title: 'This archive holds too many statements',
    description:
      'One archive can hold 500 statements. Split it into smaller archives. Nothing was imported.',
  });
});

test('a table in no layout Wisp knows is offered to have its columns worked out, only while that is on', () => {
  const names = ['statement-april.xml', 'export.csv'];
  expect(
    describeRefusal(refusal({code: 'layout_unknown', file: 2}), names, {mapper: true}),
  ).toEqual({
    kind: 'refused',
    code: 'layout_unknown',
    title: "Wisp doesn't know this file's layout yet",
    description:
      'export.csv: Wisp can work out which column is which. It sends the column names and a masked sample of rows to the AI. Nothing was imported.',
    retry: false,
    mapFile: 2,
  });
  expect(
    describeRefusal(refusal({code: 'layout_not_recognized', file: 1, layout: 'ing-nl'}), names, {
      mapper: true,
    }),
  ).toMatchObject({
    title: "This file doesn't look the way ING's exports usually do",
    description:
      'statement-april.xml: Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. Wisp can also work out which column is which. It sends the column names and a masked sample of rows to the AI. Nothing was imported.',
    mapFile: 1,
  });
  expect(describeRefusal(refusal({code: 'layout_unknown', file: 1}), ['export.csv'])).toMatchObject(
    {
      description:
        'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.',
      mapFile: null,
    },
  );
  expect(
    describeRefusal(refusal({code: 'layout_not_recognized', file: 1, layout: 'ing-nl'}), ['a.csv']),
  ).toMatchObject({
    title: "This file doesn't look the way ING's exports usually do",
    mapFile: null,
  });
  expect(
    describeRefusal(refusal({code: 'layout_not_mappable', file: 1}), ['a.csv'], {mapper: true}),
  ).toMatchObject({
    description:
      'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.',
    mapFile: null,
  });
  expect(
    describeRefusal(refusal({code: 'mapper_unavailable', file: 1}), ['a.csv'], {mapper: true}),
  ).toMatchObject({
    title: "Wisp can't work out columns right now",
    description:
      'Try again later. Each try counts towards the 5 allowed in 24 hours. Nothing was imported.',
    mapFile: 1,
  });
});

test('every refusal has a title without a full stop, then says once that nothing was imported', () => {
  for (const code of BANK_IMPORT_ERROR_CODES) {
    const {title, description} = describeRefusal(refusal({code}), []) as {
      title: string;
      description: string;
    };
    expect(title, code).toMatch(/[^.]$/);
    expect(description.split('Nothing was imported.'), code).toEqual([
      expect.stringMatching(/\.\s$/),
      '',
    ]);
  }
});

test('a choice of files too large for one drop is refused before uploading, as the API would', () => {
  const MB = 1024 * 1024;
  const sized = (...megabytes: number[]) => megabytes.map((size) => ({size: size * MB}));
  expect(refuseBySize(sized(10, 10, 5))).toBeNull();
  expect(refuseBySize(Array.from({length: 20}, () => ({size: 1})))).toBeNull();
  expect(refuseBySize(sized(10, 10, 5).concat({size: 1}))).toMatchObject({
    code: 'drop_too_large',
    file: null,
  });
  expect(refuseBySize(sized(1).concat({size: 10 * MB + 1}))).toMatchObject({
    code: 'file_too_large',
    file: 2,
  });
  expect(refuseBySize(Array.from({length: 21}, () => ({size: 1})))).toMatchObject({
    code: 'too_many_files',
  });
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
    describeRefusal(refusal({code: 'target_account_unconfirmed', accountQuestions: questions}), []),
  ).toEqual({kind: 'question', code: 'target_account_unconfirmed', questions});
  expect(
    describeRefusal(refusal({code: 'ambiguous_target_account', accountQuestions: []}), []),
  ).toMatchObject({
    kind: 'refused',
    title: 'This file fits more than one account',
    description:
      'More than one of your accounts has the account number this file names. Nothing was imported.',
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
    mappingInWords({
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
    'Date: column 1',
    'Amount: column 2, negative for money out',
    'Name on money in: column 3',
    'Name on money out: column 5',
    'Their account: column 6',
    'Dates written DD.MM.YYYY',
  ]);
});

test('a proposed layout in words says when positive amounts are money out', () => {
  expect(
    mappingInWords({
      columns: [{field: 'amount', column: 7, header: 'Belopp'}],
      amount: 'positiveOut',
      direction: null,
      balance: null,
      accountLine: null,
      dateFormat: 'YYYY-MM-DD',
    }),
  ).toEqual(['Amount: column 7, positive for money out', 'Dates written YYYY-MM-DD']);
});
