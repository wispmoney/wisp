import type {Page, Route} from '@playwright/test';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportList,
  type BankImportNeverSentRow,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, statementImport, test} from '../../fixtures';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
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
import {overSettings} from '../../utils/settings';
import {EXAMPLE_IBAN, camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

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

test.describe('rows a bank never sent', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('lists the rows a bank never sent by who they went to, and adds one or a whole group in place', async ({
    page,
    bankData,
  }) => {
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
    await page.route(`${API_URL}/bank-imports/*/never-sent-rows`, (route) => {
      if (route.request().method() === 'GET') neverSentReads++;
      return route.fallback();
    });
    let release!: () => void;
    let held = new Promise<void>((resolve) => (release = resolve));
    const adds: number[] = [];
    await page.route(`${API_URL}/bank-imports/*/never-sent-rows/add`, async (route) => {
      adds.push(
        (route.request().postDataJSON() as AddBankImportNeverSentRowsRequest).rowIds.length,
      );
      await held;
      await route.fallback();
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([JUNE]);
    await files.confirm();

    await expect(files.fact('New transactions')).toContainText('None');
    await expect(files.fact('Possible duplicates')).toHaveCount(0);
    await expect(files.sheet.getByRole('button', {name: /possible duplicate/})).toHaveCount(0);
    const line = files.sheet.getByRole('button', {name: '4 rows not added'});
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(neverSentReads).toBe(0);

    await line.click();
    await expect(line).toHaveAttribute('aria-expanded', 'true');
    await expect(
      files.sheet.getByText(
        "Your bank's own records for these days don't include these rows, so Wisp didn't add them. Add any you know happened.",
      ),
    ).toBeVisible();
    const groups = files.neverSentGroups('Rows not added');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toContainText('Example Pocket');
    await expect(groups.nth(0)).toContainText('3 rows');
    await expect(groups.nth(1)).toContainText('Example Fee');
    await expect(files.sheet.getByRole('button', {name: /^Add all/})).toHaveCount(0);
    const pocketRows = groups.nth(0).getByRole('listitem');
    await expect(pocketRows).toHaveCount(3);
    await expect(pocketRows.nth(0)).toContainText('Round-up');
    await expect(pocketRows.nth(2)).toContainText('Top-up');

    let releaseList!: () => void;
    const listHeld = new Promise<void>((resolve) => (releaseList = resolve));
    let listReads = 0;
    await page.route(`${API_URL}/bank-imports`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      listReads++;
      await listHeld;
      await route.fallback();
    });
    const addFee = groups.nth(1).getByRole('button', {name: 'Add Example Fee on 3 Jun'});
    try {
      await addFee.click();
      await expect(groups.nth(1).getByRole('button', {name: 'Adding…'})).toBeDisabled();
      await expect(
        groups.nth(0).getByRole('button', {name: 'Add 3 from Example Pocket'}),
      ).toBeDisabled();
    } finally {
      release();
    }
    try {
      await expect(groups.nth(1).getByRole('status')).toHaveText('Added');
      await expect(files.sheet.getByRole('button', {name: '3 rows not added'})).toBeVisible();
      await expect(files.fact('New transactions')).toContainText('1');
      await expect.poll(() => listReads).toBeGreaterThan(0);
    } finally {
      releaseList();
    }

    held = Promise.resolve();
    await groups.nth(0).getByRole('button', {name: 'Add 3 from Example Pocket'}).click();
    await expect(pocketRows.getByRole('status')).toHaveText(['Added', 'Added', 'Added']);
    await expect(files.sheet.getByRole('button', {name: 'Added every row'})).toBeVisible();
    await expect(files.fact('New transactions')).toContainText('4');
    expect(adds).toEqual([1, 3]);
    expect(neverSentReads).toBe(1);

    await page.goto('/transactions');
    await expect(page.getByRole('main')).toContainText('Example Fee');
  });

  async function refuseAddThenReread(
    page: Page,
    bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
    before: (importId: string, feeId: string) => Promise<void>,
    reread: (route: Route) => Promise<void> = (route) => route.fallback(),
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
    await page.route(`${API_URL}/bank-imports/*/never-sent-rows`, (route) => {
      reads += 1;
      return reads === 2 ? reread(route) : route.fallback();
    });
    let adds = 0;
    await page.route(`${API_URL}/bank-imports/*/never-sent-rows/add`, (route) => {
      adds += 1;
      return route.fallback();
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([FEE_AND_CHARGE]);
    await files.confirm();
    const list = files.sheet.getByRole('region', {name: 'Rows not added'});
    await list.getByRole('button', {name: '2 rows not added'}).click();
    await expect(list.getByRole('button', {name: 'Add Example Fee on 3 Jun'})).toBeEnabled();
    const {imports} = (await (
      await page.request.get(`${API_URL}/bank-imports`)
    ).json()) as BankImportList;
    const rows = (await (
      await page.request.get(`${API_URL}/bank-imports/${imports[0].id}/never-sent-rows`)
    ).json()) as BankImportNeverSentRow[];
    const fee = rows.find(({row}) => row.description === 'Example Fee')!;
    await before(imports[0].id, fee.id);
    await list.getByRole('button', {name: 'Add Example Fee on 3 Jun'}).click();
    return {list, reads: () => reads, adds: () => adds};
  }

  const addElsewhere = (page: Page) => async (importId: string, feeId: string) => {
    const response = await page.request.post(
      `${API_URL}/bank-imports/${importId}/never-sent-rows/add`,
      {data: {rowIds: [feeId]}, headers: APP_ORIGIN_HEADERS},
    );
    expect(response.status()).toBe(200);
  };

  test('a refused add whose list cannot be read again leaves the list as it was', async ({
    page,
    bankData,
  }) => {
    const {list, reads, adds} = await refuseAddThenReread(
      page,
      bankData,
      addElsewhere(page),
      (route) => fulfillJson(route, {statusCode: 429, message: 'Too Many Requests'}, 429),
    );

    const shown = toasts(page);
    await expect(shown.filter({hasText: "Couldn't add the transaction"})).toBeVisible();
    await expect(shown.filter({hasText: 'Too many requests'})).toBeVisible();
    await expect.poll(reads).toBe(2);
    expect(await countAfterToasts(page, shown)).toBe(2);
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(list.getByRole('button', {name: 'Add Example Fee on 3 Jun'})).toBeEnabled();
    await expect(list.getByRole('button', {name: 'Add Example Charge on 3 Jun'})).toBeEnabled();
    expect(adds()).toBe(1);
  });

  test('an add refused because the import is gone does not read the list again', async ({
    page,
    bankData,
  }) => {
    const {list, reads} = await refuseAddThenReread(page, bankData, async (importId) => {
      const response = await page.request.delete(`${API_URL}/bank-imports/${importId}`, {
        headers: APP_ORIGIN_HEADERS,
      });
      expect(response.status()).toBe(204);
    });

    const shown = toasts(page);
    await expect(shown).toContainText("Couldn't add the transaction");
    expect(await countAfterToasts(page, shown)).toBe(1);
    expect(reads()).toBe(1);
    await expect(list.getByRole('button', {name: 'Add Example Charge on 3 Jun'})).toBeEnabled();
    await expect(list.getByRole('status')).toHaveCount(0);
  });

  test('a refused add whose list is read again after the session ended signs out', async ({
    page,
    bankData,
  }) => {
    await refuseAddThenReread(page, bankData, addElsewhere(page), (route) =>
      fulfillJson(route, {statusCode: 401, message: 'Unauthorized'}, 401),
    );

    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('rows a bank never sent, against a mocked API', () => {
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

  test('a group too large for one request refused partway shows every row the API has added as added, here or in another tab', async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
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
    const fee: BankImportNeverSentRow = {
      ...pocket[0],
      id: '00000000-0000-4000-8000-100000000000',
      row: {...pocket[0].row, amount: '-30.00', counterpartyName: null, description: 'Example Fee'},
    };
    const removed: BankImportNeverSentRow = {
      ...pocket[0],
      id: '00000000-0000-4000-8000-200000000000',
      kind: 'removed_by_sync',
      row: {...pocket[0].row, amount: '-12.00', counterpartyName: 'Example Gym', description: null},
    };
    const rows = [...pocket, fee, removed];
    const api = await mockFileImport(page, {
      uploads: [
        created(
          importSummary({
            rowsAdded: 0,
            rowsDoubtful: 0,
            rowsNotInBank: pocket.length + 1,
            rowsRemovedBySync: 1,
          }),
        ),
      ],
      neverSentRows: rows,
      failAdds: {2: 409},
    });
    const last = pocket[BANK_IMPORT_MAX_ROWS_PER_ADD].id;
    await page.route(`${API_URL}/bank-imports/*/never-sent-rows/add`, async (route) => {
      const request = route.request().postDataJSON() as AddBankImportNeverSentRowsRequest;
      if (request.rowIds.includes(last)) await held;
      await route.fallback();
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('june.xml')]);
    await importFound(dialog);
    const summaryBody = dialog;
    await summaryBody.getByRole('button', {name: '502 rows not added'}).click();
    const groups = summaryBody
      .getByRole('list', {name: 'Rows not added'})
      .getByRole('listitem')
      .filter({has: page.getByRole('list')});
    const group = groups.first();

    await group.getByRole('button', {name: 'Add 501 from Example Pocket'}).click();
    const removedList = summaryBody.getByRole('region', {name: 'Removed transactions'});
    try {
      await expect(group.getByRole('listitem').first().getByRole('status')).toHaveText('Added');
      await expect(group.getByRole('button', {name: 'Adding…'})).toBeDisabled();
      await removedList.getByRole('button', {name: '1 transaction removed'}).click();
      await removedList.getByRole('button', {name: /^Add back .* on 2 Jun$/}).click();
      await expect(removedList.getByRole('status')).toHaveText('Added back');
    } finally {
      api.added.add(last);
      api.added.add(fee.id);
      release();
    }
    const shown = toasts(page);
    await expect(shown).toContainText("Couldn't add the transaction");
    expect(await countAfterToasts(page, shown)).toBe(1);
    await expect.poll(() => api.neverSentReads).toBe(2);
    await expect(removedList.getByRole('status')).toHaveText('Added back');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(1).getByRole('status')).toHaveText('Added');
    await expect(
      summaryBody
        .getByRole('region', {name: 'Rows not added'})
        .getByRole('button', {name: /^Add /}),
    ).toHaveCount(0);
    await group.getByRole('button', {name: 'Show all 501'}).click();
    await expect(group.getByRole('listitem').last().getByRole('status')).toHaveText('Added');
    expect(api.adds.map(({rowIds}) => rowIds)).toEqual([
      pocket.slice(0, BANK_IMPORT_MAX_ROWS_PER_ADD).map(({id}) => id),
      [removed.id],
      [last],
    ]);
  });

  test('shows the rows a later sync removed in the import summary only, and adds them back by row or by group', async ({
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
    const dialog = overSettings(page);
    const summaryBody = dialog;
    await expect(summaryBody.getByText('Possible duplicates')).toHaveCount(0);
    await expect(summaryBody.getByRole('button', {name: /^Not added/})).toHaveCount(0);
    const line = summaryBody.getByRole('button', {
      name: '3 transactions removed',
    });
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(api.neverSentReads).toBe(0);

    await line.click();
    await expect(
      summaryBody.getByText(
        "Your bank's own records for these days don't include these, so Wisp removed them. Add back any you know happened.",
      ),
    ).toBeVisible();
    const groups = summaryBody.getByRole('listitem').filter({has: page.getByRole('list')});
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toContainText('Example Pocket');
    await expect(summaryBody.getByRole('button', {name: /^Add back all/})).toHaveCount(0);

    await groups.nth(1).getByRole('button', {name: 'Add back Example Fee on 3 Jun'}).click();
    await expect(groups.nth(1).getByRole('status')).toHaveText('Added back');
    await expect(summaryBody.getByRole('button', {name: '2 transactions removed'})).toBeVisible();
    await expect(
      summaryBody.getByText('New transactions', {exact: true}).locator('..'),
    ).toContainText('210');

    await groups.nth(0).getByRole('button', {name: 'Add back 2 from Example Pocket'}).click();
    await expect(groups.nth(0).getByRole('listitem').getByRole('status')).toHaveText([
      'Added back',
      'Added back',
    ]);
    await expect(
      summaryBody.getByRole('button', {name: 'Added back every removed transaction'}),
    ).toBeVisible();
    expect(api.adds).toEqual([{rowIds: [rows[1].id]}, {rowIds: [rows[0].id, rows[2].id]}]);
    expect(api.neverSentReads).toBe(1);
  });

  test('keeps what was added back when a list folds and opens again while the other list stays open', async ({
    page,
  }) => {
    const row = (
      id: number,
      kind: BankImportNeverSentRow['kind'],
      description: string,
    ): BankImportNeverSentRow => ({
      id: `00000000-0000-4000-8000-00000000096${id}`,
      kind,
      bankAccountId: CHECKING.id,
      row: {
        bookingDate: '2026-06-02',
        valueDate: '2026-06-02',
        amount: '-5.00',
        currency: 'EUR',
        balanceAfter: null,
        bankReference: null,
        counterpartyName: null,
        description,
        remittanceInformation: null,
      },
    });
    const rows = [
      row(1, 'not_in_bank', 'Example Gift'),
      row(2, 'removed_by_sync', 'Example Fee'),
      row(3, 'removed_by_sync', 'Example Pocket'),
    ];
    const summary = importSummary({rowsDoubtful: 0, rowsNotInBank: 1, rowsRemovedBySync: 2});
    const api = await mockFileImport(page, {imports: [summary], neverSentRows: rows});
    await page.goto('/settings/data');
    await page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/})
      .filter({hasText: '3 files · 212 new'})
      .click();
    const summaryBody = overSettings(page);
    await summaryBody.getByRole('button', {name: '1 row not added'}).click();
    const removedLine = summaryBody.getByRole('button', {
      name: '2 transactions removed',
    });
    await removedLine.click();
    const removedList = summaryBody.getByRole('region', {name: 'Removed transactions'});
    await removedList.getByRole('button', {name: 'Add back Example Fee on 2 Jun'}).click();
    await expect(removedList.getByRole('status')).toHaveText('Added back');

    const line = summaryBody.getByRole('button', {
      name: '1 transaction removed',
    });
    await line.click();
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    await line.click();
    await expect(removedList.getByRole('status')).toHaveText('Added back');
    await expect(
      removedList.getByRole('button', {name: 'Add back Example Fee on 2 Jun'}),
    ).toHaveCount(0);
    await expect(
      removedList.getByRole('button', {name: 'Add back Example Pocket on 2 Jun'}),
    ).toBeEnabled();
    expect(api.adds).toEqual([{rowIds: [rows[1].id]}]);
  });
});
