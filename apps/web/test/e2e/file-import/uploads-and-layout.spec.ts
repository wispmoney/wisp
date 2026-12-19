import type {Locator, Page, Route} from '@playwright/test';
import {
  type BankImportDoubtfulRow,
  type BankImportLayoutProposal,
  type BankImportNeverSentRow,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, accountsPage, expect, sidebar, test} from '../../fixtures';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  LAYOUT_ID,
  TODAY,
  created,
  expectCurrencyInside,
  expectInsideViewport,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  refused,
  reopenImport,
  sentForm,
  statement,
} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  wheelIntoView,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

function layoutProposal(fields: Partial<BankImportLayoutProposal> = {}): BankImportLayoutProposal {
  const row = (date: string, amount: string, counterparty: string, description: string) => ({
    date,
    amount,
    currency: 'EUR',
    counterparty,
    description,
    balanceAfter: null,
  });
  return {
    id: '00000000-0000-4000-8000-000000000701',
    expiresAt: '2026-11-12T10:00:00.000Z',
    bankName: 'Example Bank',
    currencyNeeded: false,
    defaultCurrency: 'EUR',
    mapping: {
      columns: [
        {field: 'date', column: 1, header: 'Buchungstag'},
        {field: 'moneyOut', column: 5, header: 'Soll'},
        {field: 'moneyIn', column: 6, header: 'Haben'},
        {field: 'currency', column: 7, header: 'Währung'},
        {field: 'counterparty', column: 3, header: 'Auftraggeber/Empfänger'},
        {field: 'description', column: 4, header: 'Verwendungszweck'},
      ],
      amount: 'debitCredit',
      direction: null,
      balance: null,
      accountLine: 2,
      dateFormat: 'DD.MM.YYYY',
    },
    dateCheck: null,
    preview: {
      rowCount: 9,
      dateFrom: '2026-03-02',
      dateTo: '2026-03-10',
      firstRows: [
        row('2026-03-02', '-12.50', 'Example Shop GmbH', 'Card payment Example Shop'),
        row('2026-03-03', '-850.00', 'Example Lettings GmbH', 'Rent March'),
        row('2026-03-04', '2500.00', 'Example Employer AG', 'Salary March'),
        row('2026-03-05', '-39.99', 'Example Shop GmbH', 'Card payment Example Shop'),
        row('2026-03-06', '-4.20', 'Example Cafe', 'Coffee'),
      ],
      lastRows: [
        row('2026-03-09', '-18.00', 'Example Cinema', 'Tickets'),
        row('2026-03-10', '45.00', 'Jan Example', 'Dinner share'),
      ],
      totals: [{currency: 'EUR', moneyIn: '2545.00', moneyOut: '944.69'}],
      accounts: ['DE89370400440532013000'],
    },
    ...fields,
  };
}

const proposed =
  (proposal: BankImportLayoutProposal, hold?: Promise<void>) => async (route: Route) => {
    await hold;
    await fulfillJson(route, proposal, 201);
  };

test.describe('statement file import on Accounts', () => {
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

  test('offers both ways in on an empty page, and imports files dropped anywhere on it', async ({
    page,
  }) => {
    await mockBankConnections(page, []);
    const api = await mockFileImport(page, {uploads: [created(importSummary({filesCount: 1}))]});
    await page.goto('/accounts');

    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await expect(
      page.getByText('Connect a bank to keep its accounts up to date, or import statement files.'),
    ).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByRole('button', {name: 'Connect a bank'})).toHaveCount(1);
    await expect(main.getByRole('button', {name: 'Import a file'})).toHaveCount(1);

    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['synthetic'], 'dropped-statement.xml'));
      return data;
    });
    const column = page.getByRole('main');
    await column.dispatchEvent('dragenter', {dataTransfer: transfer});
    await expect(page.getByText('Drop to import')).toBeVisible();
    await column.dispatchEvent('dragover', {dataTransfer: transfer});
    await column.dispatchEvent('drop', {dataTransfer: transfer});
    await expect(page.getByText('Drop to import')).toHaveCount(0);
    await importFound(page.getByRole('dialog'));
    await expect(
      page.getByRole('dialog').getByRole('heading', {name: 'Imported 1 file'}),
    ).toBeVisible();
    expect(api.uploads).toHaveLength(1);
  });

  test("imports files dropped on the dialog's drop area", async ({page}) => {
    const api = await mockFileImport(page, {uploads: [created(importSummary({filesCount: 1}))]});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    const area = dialog.getByRole('group', {name: 'Drop statement files here'});

    // Browsers: let a drop through only when the drag's last answer allows it. A drag event made in a test ignores
    // what handlers set.
    const answers = await area.evaluate((target) => {
      const data = new DataTransfer();
      data.items.add(new File(['synthetic'], 'dropped-statement.xml'));
      const written: string[] = [];
      Object.defineProperty(data, 'dropEffect', {
        set: (value: string) => written.push(value),
        get: () => written[written.length - 1] ?? 'none',
      });
      const init = {bubbles: true, cancelable: true, dataTransfer: data};
      target.dispatchEvent(new DragEvent('dragenter', init));
      target.dispatchEvent(new DragEvent('dragover', init));
      return written;
    });
    expect(answers[answers.length - 1]).toBe('copy');

    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['synthetic'], 'dropped-statement.xml'));
      return data;
    });
    await area.dispatchEvent('drop', {dataTransfer: transfer});
    await importFound(dialog);
    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(api.uploads).toHaveLength(1);
  });

  test('an import closed mid-upload still finishes, and its toast reopens the summary', async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await mockFileImport(page, {
      uploads: [
        async (route, api) => {
          await held;
          await created(importSummary())(route, api);
        },
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('a.xml'), statement('b.xml'), statement('c.xml')]);
    try {
      await importFound(dialog);
      await expect(dialog.getByRole('button', {name: 'Importing…'})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(sidebar(page).addData).toBeFocused();
    } finally {
      release();
    }
    const toast = toasts(page).filter({hasText: 'Imported 3 files'});
    await expect(toast).toBeVisible();
    await toast.getByRole('button', {name: 'View'}).click();
    await expect(
      page.getByRole('dialog').getByRole('heading', {name: 'Imported 3 files'}),
    ).toBeVisible();
  });

  test('files dropped while an earlier import is still uploading wait for it instead of starting another', async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const api = await mockFileImport(page, {
      uploads: [
        async (route, api) => {
          await held;
          await created(importSummary())(route, api);
        },
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('a.xml'), statement('b.xml'), statement('c.xml')]);
    try {
      await importFound(dialog);
      await expect(dialog.getByRole('button', {name: 'Importing…'})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      const transfer = await page.evaluateHandle(() => {
        const data = new DataTransfer();
        data.items.add(new File(['synthetic'], 'another-statement.xml'));
        return data;
      });
      const column = page.getByRole('main');
      await column.dispatchEvent('dragenter', {dataTransfer: transfer});
      await column.dispatchEvent('dragover', {dataTransfer: transfer});
      await column.dispatchEvent('drop', {dataTransfer: transfer});
      await expect(page.getByText('Drop to import')).toHaveCount(0);
      expect(api.previews).toHaveLength(1);
      expect(api.uploads).toHaveLength(1);

      await reopenImport(page);
      await expect(dialog.getByRole('button', {name: 'Importing…'})).toBeVisible();
      await expect(
        dialog.getByRole('list', {name: 'Chosen files'}).getByRole('listitem'),
      ).toHaveCount(3);
    } finally {
      release();
    }
    await expect(dialog.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
    expect(api.uploads).toHaveLength(1);
  });

  test('a busy import keeps the chosen files for another try, and a proxy size refusal reads as too large together', async ({
    page,
  }) => {
    const api = await mockFileImport(page, {
      uploads: [
        refused({code: 'import_busy', statusCode: 503}),
        Object.assign(
          (route: Route) =>
            route.fulfill({status: 413, contentType: 'text/html', body: '<html>413</html>'}),
          {refusal: true as const},
        ),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-a.xml'), statement('statement-b.xml')]);

    const alert = dialog.getByRole('alert');
    await expect(alert.getByText('Wisp is busy right now')).toBeVisible();
    await expect(alert).toContainText('Try again in a moment. Nothing was imported.');
    await expect(
      dialog.getByRole('list', {name: 'Chosen files'}).getByRole('listitem'),
    ).toHaveCount(2);

    await dialog.getByRole('button', {name: 'Import', exact: true}).click();
    await expect(alert.getByText('These files are too large together')).toBeVisible();
    await expect(alert).toContainText('Import them in smaller batches. Nothing was imported.');
    await expect(dialog.getByRole('list', {name: 'Chosen files'})).toHaveCount(0);
    expect(api.previews).toHaveLength(2);
    expect(api.uploads).toHaveLength(0);
  });

  test('a server failure after the sheet closed is told in a toast, Import a file reopens Check before you import with the name typed, and Try again imports the same files and settles the toast', async ({
    page,
  }) => {
    const summary = importSummary({filesCount: 2});
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await mockBankConnections(page, () => [{...MOCK_CONNECTION, bankAccounts: [CHECKING]}]);
    const renames: unknown[] = [];
    await page.route(
      `${API_URL}/bank-connections/${MOCK_CONNECTION.id}/accounts/${CHECKING.id}`,
      async (route) => {
        renames.push(route.request().postDataJSON());
        await fulfillJson(route, {...CHECKING, alias: 'Example everyday account'});
      },
    );
    const api = await mockFileImport(page, {
      uploads: [
        Object.assign(
          async (route: Route) => {
            await held;
            await fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
          },
          {summary},
        ),
        created(summary),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-a.xml'), statement('statement-b.xml')]);
    const name = dialog.getByRole('textbox', {name: 'Name of account 1'});
    await name.fill('Example everyday account');
    try {
      await importFound(dialog);
      await expect(dialog.getByRole('button', {name: 'Importing…'})).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      release();
    }

    const failed = page.getByText("Couldn't import these files");
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, failed)).toBe(1);
    await reopenImport(page);
    const alert = dialog.getByRole('alert');
    await expect(alert.getByText("Couldn't import these files")).toBeVisible();
    await expect(alert).toContainText('The server had an error.');
    await expect(alert).toContainText(/500 · \d{2}:\d{2}/);
    await expect(dialog.getByRole('heading', {name: 'Check before you import'})).toBeVisible();
    await expect(name).toHaveValue('Example everyday account');
    const found = dialog
      .getByRole('listitem')
      .filter({has: page.getByRole('textbox', {name: /^Name of account/})});
    expect((await boxOf(alert)).y).toBeGreaterThanOrEqual(
      (await boxOf(found)).y + (await boxOf(found)).height,
    );

    await alert.getByRole('button', {name: 'Try again'}).click();
    await expect(dialog.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    await expect(
      page.locator('[data-sonner-toast][data-removed="false"]', {
        hasText: "Couldn't import these files",
      }),
    ).toHaveCount(0, {timeout: 500});
    expect(api.uploads.map((upload) => sentForm(upload).files)).toEqual([
      ['statement-a.xml', 'statement-b.xml'],
      ['statement-a.xml', 'statement-b.xml'],
    ]);
    expect(api.previews).toHaveLength(1);
    expect(renames).toEqual([{alias: 'Example everyday account'}]);
  });

  test('a rename that fails after the import says so once, and the import stands', async ({
    page,
  }) => {
    await mockBankConnections(page, () => [{...MOCK_CONNECTION, bankAccounts: [CHECKING]}]);
    await page.route(
      `${API_URL}/bank-connections/${MOCK_CONNECTION.id}/accounts/${CHECKING.id}`,
      (route) => fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500),
    );
    await mockFileImport(page, {uploads: [created(importSummary({filesCount: 1}))]});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-a.xml')]);
    await dialog.getByRole('textbox', {name: 'Name of account 1'}).fill('Example everyday account');
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(
      await countAfterToasts(page, page.getByText("Couldn't rename Mock ASPSP checking account")),
    ).toBe(1);
    await expect(
      page.getByText('The import is done. Rename the account on Accounts.'),
    ).toBeVisible();
  });

  test('a lost connection keeps Check before you import for another try', async ({page}) => {
    await mockFileImport(page, {uploads: [(route) => route.abort('failed')]});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-a.xml'), statement('statement-b.xml')]);
    await importFound(dialog);

    await expect(page.getByText(/your change wasn't confirmed/)).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(/your change wasn't confirmed/))).toBe(1);
    await expect(dialog.getByRole('heading', {name: 'Check before you import'})).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(dialog.getByRole('button', {name: /^Import [\d,]+ transactions?$/})).toBeEnabled();
  });

  test('keeps the column preview and Your layouts inside 390px and 320px with long names and amounts', async ({
    page,
  }) => {
    const long = 'Example Household Shared Everyday Account Payment Reference 2026';
    const row = (amount: string) => ({
      date: '2026-03-02',
      amount,
      currency: 'EUR',
      counterparty: long,
      description: long,
      balanceAfter: null,
    });
    const proposal = layoutProposal({
      bankName: 'Example Bank With A Long Name For Statements Exported 2026'.slice(0, 60),
      currencyNeeded: true,
      dateCheck: {written: '03/04/2026', date: '2026-04-03'},
      mapping: {
        ...layoutProposal().mapping,
        columns: layoutProposal().mapping.columns.map((column) => ({...column, header: long})),
      },
      preview: {
        ...layoutProposal().preview,
        rowCount: 1_234_567,
        firstRows: Array.from({length: 5}, () => row('-1234567.89')),
        lastRows: [row('1234567.89'), row('-1234567.89')],
        totals: [{currency: 'EUR', moneyIn: '987654321.00', moneyOut: '987654321.00'}],
        accounts: ['DE89370400440532013000', 'GB82WEST12345698765432'],
      },
    });
    await mockFileImport(page, {
      mapper: true,
      uploads: [refused({code: 'layout_unknown', file: 1})],
      proposals: [proposed(proposal)],
      layouts: [{id: LAYOUT_ID, bankName: proposal.bankName!, createdAt: TODAY.toISOString()}],
    });
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement(`${long}.csv`)]);
    await dialog.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(dialog.getByRole('note', {name: 'Date check'})).toBeVisible();

    const previewRow = dialog
      .getByRole('group', {name: 'Preview'})
      .getByRole('listitem')
      .filter({hasNotText: / more$/})
      .last();
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 844});
      await animationsSettled(dialog);
      await expect
        .poll(async () => {
          const [box, tile] = await Promise.all([
            previewRow.boundingBox(),
            previewRow.locator('[aria-hidden="true"]').first().boundingBox(),
          ]);
          return box && tile ? [box.height, tile.width, tile.height] : null;
        })
        .toEqual([60, 36, 36]);
    }
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 700});
      await expectNoHorizontalOverflow(page);
      const confirm = dialog.getByRole('button', {name: 'Looks right'});
      await expect(confirm).toBeInViewport();
      expect((await boxOf(confirm)).height).toBeGreaterThanOrEqual(44);
    }
    await dialog.getByRole('button', {name: 'Not right'}).click();
    await dialog.getByRole('button', {name: 'Supported files'}).click();
    const supported = page.getByRole('dialog', {name: 'Supported files'});
    await expect(supported.getByRole('list', {name: 'Your layouts'})).toBeVisible();
    const remove = supported.getByRole('button', {name: `Remove ${proposal.bankName}`});
    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 700});
      await animationsSettled(supported);
      await expectNoHorizontalOverflow(page);
      const [sheet, name, button] = await Promise.all([
        boxOf(supported),
        boxOf(supported.getByText(proposal.bankName!, {exact: true})),
        boxOf(remove),
      ]);
      expect(name.x + name.width).toBeLessThanOrEqual(button.x);
      expect(button.x + button.width).toBeLessThanOrEqual(sheet.x + sheet.width);
      expect(button.height).toBeGreaterThanOrEqual(44);
    }
  });

  test.describe('worst-case data on phones', () => {
    const LONG_NAME =
      `${'example-bank-statement-current-account-'.repeat(3)}v3`.slice(0, 86) + '.xml';
    const LONG_ACCOUNT = 'Household shared everyday spending account with a long alias';

    test('keeps Accounts and every state of the import inside 390px and 320px', async ({page}) => {
      test.setTimeout(40_000);
      expect(LONG_NAME).toHaveLength(90);
      expect(LONG_ACCOUNT).toHaveLength(60);
      await page.setViewportSize({width: 390, height: 844});
      const worst = importSummary({
        filesCount: 12,
        rowsAdded: 1_234_567,
        rowsAlreadyPresent: 7_654_321,
        rowsDoubtful: 40,
        rowsNotInBank: 1_234,
        accounts: [
          {id: CHECKING.id, name: null, currency: 'EUR', created: false, removedWithImport: false},
          {
            id: FILE_ACCOUNT_ID,
            name: null,
            currency: 'EUR',
            created: true,
            removedWithImport: false,
          },
        ],
        accountsWithoutBalance: [{id: FILE_ACCOUNT_ID, name: null, currency: 'EUR'}],
      });
      const rows = Array.from({length: 40}, (_, index) =>
        doubtfulRow(
          `00000000-0000-4000-8000-0000000008${String(index).padStart(2, '0')}`,
          `${LONG_ACCOUNT} payment ${index}`,
          '-1234567.89',
          [
            candidate(
              `00000000-0000-4000-8000-0000000009${String(index).padStart(2, '0')}`,
              LONG_ACCOUNT,
              '-1234567.89',
            ),
          ],
        ),
      );
      await mockBankConnections(page, [
        {
          ...MOCK_CONNECTION,
          bankAccounts: [{...CHECKING, alias: LONG_ACCOUNT, currentBalanceAmount: '-1234567.89'}],
        },
        {
          ...IMPORTED_FILES,
          bankAccounts: [
            {
              ...IMPORTED_FILES.bankAccounts[0],
              alias: LONG_ACCOUNT,
              currentBalanceAmount: null,
              balanceSource: null,
            },
          ],
        },
      ]);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const neverSent = Array.from({length: 60}, (_, index): BankImportNeverSentRow => ({
        id: `00000000-0000-4000-8000-0000000007${String(index).padStart(2, '0')}`,
        kind: 'not_in_bank',
        bankAccountId: CHECKING.id,
        row: {
          ...doubtfulRow('', '', '', []).row,
          amount: '-1234567.89',
          counterpartyName: index < 5 ? LONG_ACCOUNT : null,
          description: `${LONG_ACCOUNT} ${index}`,
        },
      }));
      await mockFileImport(page, {
        imports: [worst],
        doubtfulRows: rows,
        neverSentRows: neverSent,
        uploads: [
          async (route, api) => {
            await held;
            await created(worst)(route, api);
          },
        ],
      });
      await page.goto('/accounts');
      await expect(accountsPage(page).accounts).toHaveCount(2);

      for (const width of [390, 320]) {
        await page.setViewportSize({width, height: 700});
        await expectNoHorizontalOverflow(page);
      }

      const dialog = await openImport(page);
      await expect(dialog.getByRole('group', {name: 'Drop statement files here'})).toHaveCount(0);
      const choose = dialog.getByRole('button', {name: 'Choose the file'});
      expect((await boxOf(choose)).width).toBeGreaterThan(250);
      await dialog
        .getByTestId('bank-import-file-input')
        .setInputFiles(
          Array.from({length: 12}, (_, index) => statement(`${index}${LONG_NAME.slice(1)}`)),
        );
      await expect(dialog.getByRole('heading', {name: 'Check before you import'})).toBeVisible();
      await expectInsideViewport(
        page,
        dialog.getByRole('button', {name: /^Import [\d,]+ transactions$/}),
      );
      await expectNoHorizontalOverflow(page);
      await expectNothingWiderThan(dialog);
      const pending = dialog.getByRole('button', {name: 'Importing…'});
      try {
        await importFound(dialog);
        await expect(pending).toBeVisible();
        await expectInsideViewport(page, pending);
        await expectNoHorizontalOverflow(page);
        await expectNothingWiderThan(dialog);
      } finally {
        release();
      }

      await expect(dialog.getByRole('heading', {name: 'Imported 12 files'})).toBeVisible();
      await expect(dialog.getByText('1,234,567', {exact: true})).toBeVisible();
      const balance = dialog.getByLabel(`Balance of ${LONG_ACCOUNT} today`);
      await expect(balance).toBeVisible();
      await balance.fill('-123456789012345678901234567890.55');
      await expectCurrencyInside(balance, 'EUR');
      expect(await balance.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        true,
      );
      await expectNothingWiderThan(dialog);
      await dialog.getByRole('button', {name: '1,234 rows not added'}).click();
      const groups = dialog
        .getByRole('list', {name: 'Rows not added'})
        .getByRole('listitem')
        .filter({has: page.getByRole('list')});
      await expect(groups).toHaveCount(50);
      await expect(groups.first()).toContainText('5 rows');
      const addGroup = groups.first().getByRole('button', {name: `Add 5 from ${LONG_ACCOUNT}`});
      const addRow = groups.first().getByRole('listitem').first().getByRole('button');
      const addOnlyRow = groups.nth(1).getByRole('button', {name: /^Add /});
      for (const button of [addGroup, addRow, addOnlyRow])
        expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
      const look = (button: Locator) =>
        button.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            border: style.borderTopWidth,
            background: style.backgroundColor,
            color: style.color,
          };
        });
      const [groupLook, rowLook, onlyRowLook] = await Promise.all([
        look(addGroup),
        look(addRow),
        look(addOnlyRow),
      ]);
      expect(groupLook.border).toBe('1px');
      expect(rowLook.border).toBe('0px');
      expect(rowLook.background).toBe('rgba(0, 0, 0, 0)');
      expect(onlyRowLook).toEqual(rowLook);
      await expectWrappedInFull(groups.first().getByText(LONG_ACCOUNT, {exact: true}));
      await expectWrappedInFull(groups.first().getByText(`${LONG_ACCOUNT} 0`, {exact: true}));
      await expectWrappedInFull(dialog.getByText(`${LONG_ACCOUNT} 5`, {exact: true}));
      expect(
        (await boxOf(groups.first().getByText(`${LONG_ACCOUNT} 0`, {exact: true}))).width,
      ).toBeGreaterThan(120);
      await expectNothingWiderThan(dialog);
      await dialog.getByRole('button', {name: 'Show 6 more'}).click();
      await expect(groups).toHaveCount(56);
      await expectNothingWiderThan(dialog);
      const review = dialog.getByRole('button', {name: 'Review 40 possible duplicates'});
      await expectInsideViewport(page, review);
      await review.click();
      await expect(
        dialog.getByRole('heading', {name: 'Review 40 possible duplicates'}),
      ).toBeVisible();
      await expect(
        dialog.getByRole('list', {name: 'Possible duplicates'}).locator(':scope > li'),
      ).toHaveCount(40);
      const block = dialog
        .getByRole('list', {name: 'Possible duplicates'})
        .locator(':scope > li')
        .first();
      await expectWrappedInFull(block.getByText(`${LONG_ACCOUNT} payment 0`, {exact: true}));
      const match = block.getByText(LONG_ACCOUNT, {exact: true});
      expect(
        await match.evaluate(
          (element) =>
            element.getBoundingClientRect().height <=
            2 * parseFloat(getComputedStyle(element).lineHeight) + 0.5,
        ),
      ).toBe(true);
      const [fileAmount, candidateAmount] = await Promise.all([
        boxOf(block.locator('.numeric').first()),
        boxOf(block.locator('.numeric').last()),
      ]);
      expect(
        Math.abs(fileAmount.x + fileAmount.width - candidateAmount.x - candidateAmount.width),
      ).toBeLessThan(1);
      await expectNothingWiderThan(dialog);
      const save = dialog.getByRole('button', {name: /^Save/});
      await expectInsideViewport(page, save);
      const last = dialog.getByText("It's a new transaction").last();
      await wheelIntoView(page, last);
      await expectInsideViewport(page, last);
      await last.click();
      await expect(save).toHaveText('Save answer');
      await expectInsideViewport(page, save);
      await expectNoHorizontalOverflow(page);
    });
  });
});

function doubtfulRow(
  id: string,
  description: string,
  amount: string,
  candidates: BankImportDoubtfulRow['candidates'],
  importedTransactionId: string | null = null,
): BankImportDoubtfulRow {
  return {
    id,
    bankAccountId: CHECKING.id,
    importedTransactionId,
    row: {
      bookingDate: '2026-10-01',
      valueDate: '2026-10-01',
      amount,
      currency: 'EUR',
      balanceAfter: null,
      bankReference: null,
      counterpartyName: null,
      description,
      remittanceInformation: null,
    },
    candidates,
  };
}

function candidate(id: string, description: string, amount: string, date = '2026-10-01') {
  return {
    id,
    transactionDate: date,
    bookingDate: date,
    valueDate: date,
    amount,
    currency: 'EUR',
    displayDescription: description,
    counterpartyName: null,
  };
}

async function expectWrappedInFull(locator: Locator) {
  const {lines, cut} = await locator.evaluate((element) => {
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
    return {
      lines: Math.round(element.getBoundingClientRect().height / lineHeight),
      cut: element.scrollHeight > element.clientHeight + 0.5,
    };
  });
  expect(lines).toBeGreaterThan(2);
  expect(cut).toBe(false);
}

async function expectNothingWiderThan(scope: ReturnType<Page['locator']>) {
  await expect
    .poll(() =>
      scope.evaluate((root) => {
        const right = window.innerWidth;
        return [...root.querySelectorAll('*')]
          .filter((element) => element.getBoundingClientRect().right > right + 0.5)
          .map((element) => element.textContent?.slice(0, 40));
      }),
    )
    .toEqual([]);
}
