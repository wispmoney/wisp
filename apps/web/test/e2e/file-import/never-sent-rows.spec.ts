import type {Page} from '@playwright/test';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportList,
  type BankImportNeverSentRow,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataPage,
  expect,
  statementImport,
  test,
} from '../../fixtures';
import {
  errorReply,
  fulfillJson,
  holdRequests,
  loseConnection,
  mockBankConnections,
  rateLimited,
} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  statement,
} from '../../utils/file-import';
import {boxOf, wheelIntoView} from '../../utils/layout';
import {EXAMPLE_IBAN, camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const FEE_AND_CHARGE = statementFile(
  'june.xml',
  camt053({
    entries: [
      {amount: '-30.00', day: '2026-06-03', info: 'Example Fee'},
      {amount: '-30.00', day: '2026-06-03', info: 'Example Charge'},
    ],
  }),
);

const JUNE = statementFile(
  'june.xml',
  camt053({
    opening: '100.00',
    closing: '50.00',
    entries: [
      {amount: '-5.00', day: '2026-06-02', info: 'Round-up', counterparty: 'Example Pocket'},
      {amount: '-30.00', day: '2026-06-03', info: 'Example Fee'},
      {amount: '-5.00', day: '2026-06-09', info: 'Round-up', counterparty: 'Example Pocket'},
      {amount: '-10.00', day: '2026-06-16', info: 'Top-up', counterparty: 'example pocket'},
    ],
  }),
);

test.describe('transactions a bank never sent', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  async function importJune(page: Page, bankData: BankData) {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          syncCoveredFrom: '2026-05-01',
          syncCoveredThrough: '2026-07-31',
        },
      ],
    });
    let neverSentReads = 0;
    const adds: number[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.origin !== API_URL) return;
      if (
        /^\/bank-imports\/[^/]+\/never-sent-rows$/.test(url.pathname) &&
        request.method() === 'GET'
      )
        neverSentReads++;
      if (/^\/bank-imports\/[^/]+\/never-sent-rows\/add$/.test(url.pathname))
        adds.push((request.postDataJSON() as AddBankImportNeverSentRowsRequest).rowIds.length);
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([JUNE]);
    await files.confirm();
    return {
      files,
      adds,
      neverSentReads: () => neverSentReads,
    };
  }

  test('open from the import on a page of their own, where the ticked ones are added and leave the list', async ({
    page,
    bankData,
  }) => {
    const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`);
    const {files, adds, neverSentReads} = await importJune(page, bankData);
    const {neverSent, sheet} = files;
    await expect(sheet.getByRole('button', {name: /possible duplicate/})).toHaveCount(0);
    await expect(neverSent.way).toHaveText('4 transactions not addedNot sent by your bank');
    expect(neverSentReads()).toBe(0);

    await neverSent.way.click();
    await expect(neverSent.heading).toHaveText('4 transactions not added');
    await expect(
      sheet
        .getByText(
          "These are in your file, but your bank didn't send them to Wisp, so they weren't added. Add any you're missing.",
        )
        .filter({visible: true}),
    ).toBeVisible();
    await expect(neverSent.rows).toHaveText([
      'Example Pocket3 transactions',
      'Round-up2 Jun-€5.00',
      'Round-up9 Jun-€5.00',
      'Top-up16 Jun-€10.00',
      'Example Fee3 Jun-€30.00',
    ]);
    await expect(sheet.getByRole('checkbox', {checked: true})).toHaveCount(0);
    await expect(neverSent.add).toHaveText(/^Tick a transaction first/);
    await expect(neverSent.add).toBeDisabled();

    await neverSent.tick(/^Example Fee/).click();
    const addOne = sheet.getByRole('button', {name: 'Add 1 transaction'});
    try {
      await addOne.click();
      await expect(sheet.getByRole('button', {name: 'Adding…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText('1 transaction added');
    await expect(neverSent.heading).toHaveText('3 transactions not added');
    await expect(neverSent.rows).toHaveCount(4);
    await expect(neverSent.add).toBeFocused();

    await files.back.click();
    await expect(sheet.getByText('1 transaction', {exact: true})).toBeVisible();
    await expect(neverSent.way).toHaveText(/^3 transactions not added/);
    await expect(neverSent.way).toBeFocused();
    expect(adds).toEqual([1]);
  });

  test('a tick for the whole group follows its rows, and once none are left the import is back', async ({
    page,
    bankData,
  }) => {
    const {files, adds} = await importJune(page, bankData);
    const {neverSent, sheet} = files;
    await neverSent.way.click();
    const group = neverSent.tick(/^Example Pocket/);
    await group.click();
    await expect(sheet.getByRole('checkbox', {checked: true})).toHaveCount(4);
    await neverSent.tick(/^Top-up/).click();
    await expect(group).toBeChecked({indeterminate: true});
    await expect(sheet.getByRole('button', {name: 'Add 2 transactions'})).toBeEnabled();
    await group.click();
    await expect(group).toBeChecked();
    await neverSent.tick(/^Example Fee/).click();
    await sheet.getByRole('button', {name: 'Add 4 transactions'}).click();
    await expect(sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    await expect(toasts(page)).toContainText('4 transactions added');
    await expect(sheet.getByText('4 transactions', {exact: true})).toBeVisible();
    await expect(neverSent.way).toHaveCount(0);
    expect(adds).toEqual([4]);

    await page.goto('/transactions');
    await expect(page.getByRole('main')).toContainText('Example Fee');
  });

  async function refuseAddThenReread(
    page: Page,
    bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
    before: (importId: string, feeId: string) => Promise<void>,
    reread?: (page: Page, url: string) => Promise<unknown>,
  ) {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          syncCoveredFrom: '2026-05-01',
          syncCoveredThrough: '2026-07-31',
        },
      ],
    });
    let reads = 0;
    let adds = 0;
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.origin !== API_URL) return;
      if (/^\/bank-imports\/[^/]+\/never-sent-rows$/.test(url.pathname)) reads += 1;
      if (/^\/bank-imports\/[^/]+\/never-sent-rows\/add$/.test(url.pathname)) adds += 1;
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([FEE_AND_CHARGE]);
    await files.confirm();
    const {neverSent, sheet} = files;
    await neverSent.way.click();
    await neverSent.tick(/^Example Fee/).click();
    const {imports} = (await (
      await page.request.get(`${API_URL}/bank-imports`)
    ).json()) as BankImportList;
    const rows = (await (
      await page.request.get(`${API_URL}/bank-imports/${imports[0].id}/never-sent-rows`)
    ).json()) as BankImportNeverSentRow[];
    const fee = rows.find(({row}) => row.description === 'Example Fee')!;
    await before(imports[0].id, fee.id);
    await reread?.(page, `${API_URL}/bank-imports/*/never-sent-rows`);
    await sheet.getByRole('button', {name: 'Add 1 transaction'}).click();
    return {neverSent, reads: () => reads, adds: () => adds};
  }

  const addElsewhere = (page: Page) => async (importId: string, feeId: string) => {
    const response = await page.request.post(
      `${API_URL}/bank-imports/${importId}/never-sent-rows/add`,
      {data: {rowIds: [feeId]}, headers: APP_ORIGIN_HEADERS},
    );
    expect(response.status()).toBe(200);
  };

  test('a refused add whose list cannot be read again says so, and reading it again shows what is left', async ({
    page,
    bankData,
  }) => {
    const {neverSent, reads, adds} = await refuseAddThenReread(
      page,
      bankData,
      addElsewhere(page),
      (scoped, url) =>
        rateLimited(scoped, url, {times: 1, body: {statusCode: 429, message: 'Too Many Requests'}}),
    );

    await expect(page.getByText("Couldn't load these transactions")).toBeVisible();
    await expect(neverSent.add).toHaveCount(0);
    expect(reads()).toBe(2);
    await neverSent.again.click();
    await expect(neverSent.rows).toHaveText([/^Example Charge/]);
    await expect(neverSent.add).toHaveText(/^Tick a transaction first/);
    expect(adds()).toBe(1);
  });

  test('an add refused because the import is gone says so once and leaves the import', async ({
    page,
    bankData,
  }) => {
    const {neverSent} = await refuseAddThenReread(page, bankData, async (importId) => {
      const response = await page.request.delete(`${API_URL}/bank-imports/${importId}`, {
        headers: APP_ORIGIN_HEADERS,
      });
      expect(response.status()).toBe(204);
    });

    const shown = toasts(page);
    await expect(shown).toContainText("Couldn't find this import");
    expect(await countAfterToasts(page, shown)).toBe(1);
    await expect(neverSent.rows).toHaveCount(0);
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  });

  test('a refused add whose list is read again after the session ended signs out', async ({
    page,
    bankData,
  }) => {
    await refuseAddThenReread(page, bankData, addElsewhere(page), (scoped, url) =>
      errorReply(scoped, url, {
        status: 401,
        times: 1,
        body: {statusCode: 401, message: 'Unauthorized'},
      }),
    );

    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('transactions a bank never sent, against a mocked API', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, [MOCK_CONNECTION]);
  });

  test('a group too large for one request refused partway keeps what is left ticked, and adds it on the next try', async ({
    page,
  }) => {
    const pocket = Array.from(
      {length: BANK_IMPORT_MAX_ROWS_PER_ADD + 1},
      (_, index): BankImportNeverSentRow => ({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        kind: 'not_in_bank',
        bankAccountId: CHECKING.id,
        row: {
          bookingDate: '2026-06-02',
          valueDate: '2026-06-02',
          amount: '-0.50',
          currency: 'EUR',
          balanceAfter: null,
          bankReference: null,
          counterpartyName: 'Example Pocket',
          description: 'Round-up',
          remittanceInformation: null,
        },
      }),
    );
    const api = await mockFileImport(page, {
      uploads: [
        created(
          importSummary({
            rowsAdded: 0,
            rowsDoubtful: 0,
            rowsNotInBank: pocket.length,
          }),
        ),
      ],
      neverSentRows: pocket,
      failAdds: {1: 409},
    });
    const last = pocket[BANK_IMPORT_MAX_ROWS_PER_ADD].id;
    const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`, {
      when: (request) =>
        (request.postDataJSON() as AddBankImportNeverSentRowsRequest).rowIds.includes(last),
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('june.xml')]);
    await importFound(dialog);
    const {neverSent, alert} = statementImport(page);
    await neverSent.way.click();
    await neverSent.tick(/^Example Pocket/).click();
    await dialog.getByRole('button', {name: 'Add 501 transactions'}).click();
    try {
      await expect.poll(() => release.held.length).toBe(1);
      await expect(dialog.getByRole('button', {name: 'Adding…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(alert).toHaveText("Couldn't add 1 transaction. Try again.");
    await expect(neverSent.rows).toHaveCount(1);
    await expect(neverSent.tick(/^Example Pocket/)).toBeChecked();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect.poll(() => api.neverSentReads).toBe(2);
    await neverSent.again.click();
    await expect(neverSent.heading).toHaveCount(0);
    await expect(neverSent.way).toHaveCount(0);
    expect(api.adds.map(({rowIds}) => rowIds)).toEqual([
      pocket.slice(0, BANK_IMPORT_MAX_ROWS_PER_ADD).map(({id}) => id),
      [last],
      [last],
    ]);
  });

  test('a long list grows while scrolling, and drops the ones another tab added', async ({
    page,
  }) => {
    const missing = (index: number, row: Partial<BankImportNeverSentRow['row']>) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      kind: 'not_in_bank' as const,
      bankAccountId: CHECKING.id,
      row: {
        ...fileRow({date: '2026-06-02', amount: '-0.50', description: 'Round-up'}),
        counterpartyName: 'Example Pocket',
        ...row,
      },
    });
    const pocket = Array.from({length: 60}, (_, index) => missing(index, {}));
    const fee = missing(60, {counterpartyName: null, description: 'Example Fee'});
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 61});
    const api = await mockFileImport(page, {
      imports: [summary],
      neverSentRows: [...pocket, fee],
      failAdds: {0: 409},
    });
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, alert} = statementImport(page);
    await neverSent.way.click();
    await expect(neverSent.rows).toHaveCount(51);
    await wheelIntoView(page, neverSent.rows.nth(50));
    await expect(neverSent.rows).toHaveCount(62);
    api.added.add(pocket[0].id);
    api.added.add(fee.id);
    await neverSent.tick(/^Example Pocket/).click();
    await addDataPage(page).root.getByRole('button', {name: 'Add 60 transactions'}).click();
    await expect(alert).toHaveText("Couldn't add 59 transactions. Try again.");
    await expect(neverSent.heading).toHaveText('59 transactions not added');
    await expect(neverSent.tick(/^Example Fee/)).toHaveCount(0);
  });

  test('adding while offline says so at once and can be tried again', async ({page, context}) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 1});
    const row: BankImportNeverSentRow = {
      id: '00000000-0000-4000-8000-000000000951',
      kind: 'not_in_bank',
      bankAccountId: CHECKING.id,
      row: fileRow({date: '2026-06-03', amount: '-30.00', description: 'Example Fee'}),
    };
    await mockFileImport(page, {imports: [summary], neverSentRows: [row]});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, alert} = statementImport(page);
    await neverSent.way.click();
    await expect(neverSent.heading).toHaveText('1 transaction not added');
    await expect(
      page
        .getByText(
          "This is in your file, but your bank didn't send it to Wisp, so it wasn't added. Add it if you're missing it.",
        )
        .filter({visible: true}),
    ).toBeVisible();
    await neverSent.tick(/^Example Fee/).click();
    await context.setOffline(true);
    await neverSent.add.click();
    await expect(alert).toBeVisible();
    await expect(neverSent.again).toBeEnabled();
    await neverSent.tick(/^Example Fee/).click();
    await expect(alert).toBeHidden();
    await neverSent.tick(/^Example Fee/).click();
    await context.setOffline(false);
    await neverSent.add.click();
    await expect(toasts(page)).toContainText('1 transaction added');
    await expect(neverSent.heading).toHaveCount(0);
  });

  test('the ones a later sync removed show on the import only, and are added back from their own page', async ({
    page,
  }) => {
    const removed = (
      id: number,
      bookingDate: string,
      amount: string,
      counterpartyName: string | null,
      description: string | null,
    ): BankImportNeverSentRow => ({
      id: `00000000-0000-4000-8000-00000000095${id}`,
      kind: 'removed_by_sync',
      bankAccountId: CHECKING.id,
      row: {
        bookingDate,
        valueDate: bookingDate,
        amount,
        currency: 'EUR',
        balanceAfter: null,
        bankReference: null,
        counterpartyName,
        description,
        remittanceInformation: null,
      },
    });
    const rows = [
      removed(1, '2026-06-02', '-5.00', 'Example Pocket', 'Round-up'),
      removed(2, '2026-06-03', '-30.00', null, 'Example Fee'),
      removed(3, '2026-06-09', '-5.00', 'Example Pocket', 'Round-up'),
    ];
    const summary = importSummary({rowsAdded: 209, rowsDoubtful: 0, rowsRemovedBySync: 3});
    const api = await mockFileImport(page, {imports: [summary], neverSentRows: rows});
    await page.goto('/settings/data');

    const listRow = page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/});
    await expect(listRow).toContainText('3 files · 209 new');
    await expect(listRow).not.toContainText(/removed|never sent/i);
    await listRow.click();
    const summaryBody = addDataPage(page).root;
    await expect(summaryBody.getByText('Possible duplicates')).toHaveCount(0);
    await expect(summaryBody.getByRole('button', {name: /^Not added/})).toHaveCount(0);
    const {neverSent} = statementImport(page);
    await expect(neverSent.way).toHaveText('3 transactions removedNot sent by your bank');
    expect(api.neverSentReads).toBe(0);
    await expect(summaryBody.getByText(/^209 transactions from/)).toBeVisible();

    let fails = true;
    await errorReply(page, `${API_URL}/bank-imports/*/never-sent-rows`, {
      status: 404,
      when: () => fails,
      body: {statusCode: 404, message: 'Synthetic failure'},
    });
    await neverSent.way.click();
    await expect(summaryBody.getByText("Couldn't load these transactions")).toBeVisible();
    fails = false;
    await summaryBody.getByRole('button', {name: 'Try again'}).click();
    await expect(
      summaryBody
        .getByText(
          "Your bank didn't send these to Wisp, so they were removed when your account synced. Add back any you're missing.",
        )
        .filter({visible: true}),
    ).toBeVisible();
    await expect(neverSent.rows).toHaveCount(4);
    await neverSent.tick(/^Example Fee/).click();
    await summaryBody.getByRole('button', {name: 'Add back 1 transaction'}).click();
    await expect(toasts(page)).toContainText('1 transaction added back');
    await expect(neverSent.heading).toHaveText('2 transactions removed');

    await neverSent.tick(/^Example Pocket/).click();
    await summaryBody.getByRole('button', {name: 'Add back 2 transactions'}).click();
    await expect(summaryBody.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
    await expect(neverSent.way).toHaveCount(0);
    await expect(statementImport(page).fact('New')).toContainText('212');
    expect(api.adds).toEqual([{rowIds: [rows[1].id]}, {rowIds: [rows[0].id, rows[2].id]}]);
  });

  test('adding goes on after Back, and says so on the import once it is done', async ({page}) => {
    const row: BankImportNeverSentRow = {
      id: '00000000-0000-4000-8000-000000000961',
      kind: 'not_in_bank',
      bankAccountId: CHECKING.id,
      row: fileRow({date: '2026-06-02', amount: '-5.00', description: 'Example Gift'}),
    };
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 1});
    await mockFileImport(page, {imports: [summary], neverSentRows: [row]});
    const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`);
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, back, sheet} = statementImport(page);
    await neverSent.way.click();
    await neverSent.tick(/^Example Gift/).click();
    try {
      await neverSent.add.click();
      await expect.poll(() => release.held.length).toBe(1);
      await back.click();
      await expect(neverSent.way).toBeFocused();
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText('1 transaction added');
    await expect(neverSent.way).toHaveCount(0);
    await expect(sheet.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
  });

  const missing = (index: number, name: string): BankImportNeverSentRow => ({
    id: `00000000-0000-4000-8000-00000000097${index}`,
    kind: 'not_in_bank',
    bankAccountId: CHECKING.id,
    row: fileRow({date: `2026-06-0${index}`, amount: '-5.00', description: name}),
  });

  test('a list opened again while its transactions are being added waits, and drops the added ones', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 2});
    const api = await mockFileImport(page, {
      imports: [summary],
      neverSentRows: [missing(1, 'Example Gift'), missing(2, 'Example Fee')],
    });
    const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`);
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, back} = statementImport(page);
    await neverSent.way.click();
    await neverSent.tick(/^Example Gift/).click();
    try {
      await neverSent.add.click();
      await expect.poll(() => release.held.length).toBe(1);
      await back.click();
      await neverSent.way.click();
      await expect(neverSent.rows).toHaveCount(2);
      await expect(neverSent.tick(/^Example Fee/)).toBeDisabled();
      await expect(neverSent.add).toHaveText(/Adding…/);
    } finally {
      release();
    }
    await expect(neverSent.heading).toHaveText('1 transaction not added');
    await expect(neverSent.rows).toHaveText([/^Example Fee/]);
    await neverSent.tick(/^Example Fee/).click();
    await neverSent.add.click();
    await expect(neverSent.way).toHaveCount(0);
    expect(api.adds).toHaveLength(2);
  });

  test('transactions that turn up while others are added join the list, ones that went leave it, and a lost answer is looked up', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 2});
    const listed = [missing(1, 'Example Gift'), missing(2, 'Example Fee')];
    const api = await mockFileImport(page, {
      imports: [summary],
      neverSentRows: listed,
      failAdds: {0: 409},
    });
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, alert} = statementImport(page);
    await neverSent.way.click();
    const adds = `${API_URL}/bank-imports/*/never-sent-rows/add`;
    await loseConnection(page, adds, {times: 1});
    await neverSent.tick(/^Example Gift/).click();
    await neverSent.add.click();
    await expect(alert).toHaveText("Couldn't add 1 transaction. Try again.");
    await expect(neverSent.tick(/^Example Gift/)).toBeChecked();

    await neverSent.tick(/^Example Fee/).click();
    listed.push(missing(3, 'Example Shop'));
    api.imports = [{...summary, rowsNotInBank: 3}];
    await neverSent.add.click();
    await expect(alert).toHaveText("Couldn't add 2 transactions. Try again.");
    await expect(neverSent.heading).toHaveText('3 transactions not added');
    await expect(neverSent.tick(/^Example Gift/)).toBeChecked();
    await expect(neverSent.tick(/^Example Fee/)).toBeChecked();
    await expect(neverSent.tick(/^Example Shop/)).not.toBeChecked();

    listed.splice(0, 3, missing(4, 'Example Market'));
    await loseConnection(page, adds, {times: 1});
    await neverSent.again.click();
    await expect(toasts(page)).toContainText('2 transactions added');
    await expect(neverSent.heading).toHaveText('1 transaction not added');
    await expect(neverSent.rows).toHaveText([/^Example Market/]);
  });

  test('on a phone the list stays where it is when an add makes the title shorter', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 10});
    await mockFileImport(page, {
      imports: [summary],
      neverSentRows: Array.from({length: 10}, (_, index) => ({
        ...missing(1, `Example Shop ${index}`),
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      })),
    });
    await page.goto(`/add-data?step=not-added&import=${summary.id}`);
    const {neverSent} = statementImport(page);
    const listBelowTitle = async () =>
      (await boxOf(neverSent.rows.first())).y - (await boxOf(neverSent.heading)).y;
    await expect(neverSent.rows).toHaveCount(10);
    const before = await listBelowTitle();
    await neverSent.tick(/^Example Shop 9/).click();
    await neverSent.add.click();
    await expect(neverSent.heading).toHaveText('9 transactions not added');
    expect(await listBelowTitle()).toBeCloseTo(before, 0);
  });

  test('on a computer a long list ends inside a row, so it reads as one that goes on', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1480, height: 1000});
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 40});
    await mockFileImport(page, {
      imports: [summary],
      neverSentRows: Array.from({length: 40}, (_, index) => ({
        ...missing(1, `Example Shop ${index}`),
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      })),
    });
    await page.goto(`/add-data?step=not-added&import=${summary.id}`);
    const {neverSent, sheet} = statementImport(page);
    await expect(neverSent.rows).toHaveCount(40);
    const list = await boxOf(sheet.getByRole('group', {name: '40 transactions not added'}));
    const end = list.y + list.height;
    const parts = await neverSent.rows.evaluateAll(
      (rows, bottom) =>
        rows.map((row) => {
          const {top, height} = row.getBoundingClientRect();
          return (bottom - top) / height;
        }),
      end,
    );
    const last = parts.find((part) => part > 0 && part <= 1.02);
    expect(last).toBeGreaterThan(0.2);
    expect(last).toBeLessThan(0.8);
  });

  test('when the list cannot be read after an add, the page says so, and counts what is left once it can', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 3});
    const shop = missing(3, 'Example Shop');
    const api = await mockFileImport(page, {
      imports: [summary],
      neverSentRows: [missing(1, 'Example Gift'), missing(2, 'Example Fee'), shop],
      failAdds: {0: 409},
    });
    let fails = false;
    await errorReply(page, `${API_URL}/bank-imports/*/never-sent-rows`, {
      status: 404,
      when: () => fails,
      body: {statusCode: 404, message: 'Synthetic failure'},
    });
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, alert, sheet} = statementImport(page);
    const loadFailed = sheet.getByText("Couldn't load these transactions");
    await neverSent.way.click();
    await neverSent.tick(/^Example Gift/).click();
    await neverSent.tick(/^Example Shop/).click();
    api.added.add(shop.id);
    fails = true;
    await neverSent.add.click();
    await expect(loadFailed).toBeVisible();
    fails = false;
    await neverSent.again.click();
    await expect(neverSent.rows).toHaveCount(2);
    await expect(alert).toHaveText("Couldn't add 1 transaction. Try again.");
    await neverSent.tick(/^Example Gift/).click();
    for (const {name, left} of [
      {name: /^Example Gift/, left: '1 transaction not added'},
      {name: /^Example Fee/, left: 'No transactions left to add'},
    ]) {
      await neverSent.tick(name).click();
      fails = true;
      await neverSent.add.click();
      await expect(loadFailed).toBeVisible();
      await expect(toasts(page)).toContainText('1 transaction added');
      await expect(neverSent.add).toHaveCount(0);
      await expect(sheet.getByText('All of them are in Wisp')).toHaveCount(0);
      fails = false;
      await neverSent.again.click();
      await expect(sheet.getByRole('heading', {name: left})).toBeVisible();
    }
  });

  test('a connection that drops while the list is read again after an add leaves the page usable', async ({
    page,
    context,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 2});
    await mockFileImport(page, {
      imports: [summary],
      neverSentRows: [missing(1, 'Example Gift'), missing(2, 'Example Fee')],
    });
    await page.goto(`/add-data?step=not-added&import=${summary.id}`);
    const {neverSent} = statementImport(page);
    await neverSent.tick(/^Example Gift/).click();
    const release = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows`, {
      then: (route) => route.abort('internetdisconnected'),
    });
    try {
      await neverSent.add.click();
      await expect.poll(() => release.held.length).toBe(1);
      await context.setOffline(true);
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText('1 transaction added');
    await expect(neverSent.rows).toHaveText([/^Example Fee/]);
    await neverSent.tick(/^Example Fee/).click();
    await expect(neverSent.add).toHaveText(/^Add 1 transaction/);
    await expect(neverSent.add).toBeEnabled();
  });

  test('an answer about the list from before an add does not bring the added ones back', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 2});
    const rows = [missing(1, 'Example Gift'), missing(2, 'Example Fee')];
    await mockFileImport(page, {imports: [summary], neverSentRows: rows});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {neverSent, back} = statementImport(page);
    await neverSent.way.click();
    const releaseAdd = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows/add`);
    await neverSent.tick(/^Example Gift/).click();
    await neverSent.add.click();
    await expect.poll(() => releaseAdd.held.length).toBe(1);
    await back.click();
    let isOld = true;
    const releaseOld = await holdRequests(page, `${API_URL}/bank-imports/*/never-sent-rows`, {
      when: () => isOld,
      then: (route) => fulfillJson<BankImportNeverSentRow[]>(route, rows),
    });
    try {
      await neverSent.way.click();
      await expect.poll(() => releaseOld.held.length).toBe(1);
      isOld = false;
      releaseAdd();
      await expect(neverSent.rows).toHaveText([/^Example Fee/]);
      const answered = page.waitForResponse(/\/never-sent-rows$/);
      releaseOld();
      await answered;
    } finally {
      releaseAdd();
      releaseOld();
    }
    await neverSent.tick(/^Example Fee/).click();
    await expect(neverSent.add).toHaveText(/Add 1 transaction/);
    await expect(neverSent.rows).toHaveText([/^Example Fee/]);
  });
});
