import type {Locator, Page, Request, Route} from '@playwright/test';
import type {
  BankImportDoubtfulRow,
  BankImportLayout,
  BankImportList,
  BankImportNeverSentRow,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {candidate} from '../../data/bank-import-doubtful-row.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {
  API_URL,
  accountsPage,
  addDataPage,
  expect,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {
  errorReply,
  fulfillError,
  holdRequests,
  loseReplies,
  mockApi,
  mockBankConnections,
  outsideService,
} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  TODAY,
  created,
  expectCurrencyInside,
  expectInsideViewport,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  sentForm,
  statement,
} from '../../utils/file-import';
import {boxOf, expectNoHorizontalOverflow, wheelIntoView} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  camt053,
  importStatements,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';

const statementOf = (day: string) =>
  camt053({entries: [{amount: '-12.50', day, info: 'Example Shop'}]});

const THREE = ['a', 'b', 'c'].map((name, index) =>
  statementFile(`${name}.xml`, statementOf(`2026-0${index + 3}-02`)),
);

async function holdUploads(page: Page, then?: (route: Route) => Promise<void>) {
  const uploads: Request[] = [];
  page.on('request', (request) => {
    if (request.url() === `${API_URL}/bank-imports` && request.method() === 'POST')
      uploads.push(request);
  });
  const release = await holdRequests(page, `${API_URL}/bank-imports`, {
    method: 'POST',
    times: 1,
    then,
  });
  return {release, uploads};
}

async function openCheck(page: Page) {
  await page.goto('/add-data?step=file');
  const files = statementImport(page);
  await files.fileInput.setInputFiles(THREE.slice(0, 2));
  await expect(files.checkHeading).toBeFocused();
  return files;
}

async function importWithLostReply(page: Page) {
  const release = await holdRequests(page, `${API_URL}/bank-imports`, {
    method: 'POST',
    then: (route) => route.abort('internetdisconnected'),
  });
  try {
    await statementImport(page).confirm();
    await expect.poll(() => release.held.length).toBe(1);
    await importStatements(page.request, THREE.slice(0, 2));
  } finally {
    release();
  }
  return release.held;
}

const holder = {
  bankName: 'Example Bank',
  accounts: [{name: 'Example Holder', iban: EXAMPLE_IBAN, cashAccountType: 'CACC'}],
};

test.describe('statement file uploads on Accounts', () => {
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('offers both ways in on an empty page, and imports files dropped anywhere on it, also after leaving their check', async ({
    page,
    freshAccount: _account,
  }) => {
    const sent = await watchImportPosts(page);
    await page.goto('/accounts');

    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await expect(
      page.getByText('Connect a bank to keep its accounts up to date, or import statement files.'),
    ).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByRole('button', {name: 'Connect a bank'})).toHaveCount(1);
    await expect(main.getByRole('button', {name: 'Import a file'})).toHaveCount(1);

    const files = statementImport(page);
    await files.drop(main, [{name: 'dropped-statement.xml', content: statementOf('2026-03-02')}]);
    await expect(page.getByText('Drop to import')).toHaveCount(0);
    await expect(files.checkHeading).toBeFocused();
    await files.leave();
    await main.getByRole('button', {name: 'Import a file'}).click();
    await expect(files.checkHeading).toBeFocused();
    await files.confirm();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(sent.uploads).toHaveLength(1);
  });

  test('imports files dropped on the drop area, which lights up while they are over it', async ({
    page,
    freshAccount: _account,
  }) => {
    const sent = await watchImportPosts(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    const area = files.dropArea;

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
    await expect(area).toHaveAttribute('data-over', 'true');
    await area.dispatchEvent('dragleave');
    await expect(area).not.toHaveAttribute('data-over');

    const transfer = await page.evaluateHandle((content) => {
      const data = new DataTransfer();
      data.items.add(new File([content], 'dropped-statement.xml'));
      return data;
    }, statementOf('2026-03-02'));
    await area.dispatchEvent('drop', {dataTransfer: transfer});
    await files.confirm();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(sent.uploads).toHaveLength(1);
  });

  test('an import closed mid-upload still finishes, and its toast reopens the summary', async ({
    page,
    freshAccount: _account,
  }) => {
    const {release} = await holdUploads(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE);
    try {
      await files.confirm();
      await expect(files.importing).toBeVisible();
      await files.leave();
      await expect(sidebar(page).addData).toBeFocused();
    } finally {
      release();
    }
    const toast = toasts(page).filter({hasText: 'Imported 3 files'});
    await expect(toast).toBeVisible();
    await toast.getByRole('button', {name: 'View'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
  });

  test('files dropped while an earlier import is still uploading wait for it instead of starting another', async ({
    page,
    freshAccount: _account,
  }) => {
    const sent = await watchImportPosts(page);
    const {release, uploads} = await holdUploads(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE);
    try {
      await files.confirm();
      await expect(files.importing).toBeVisible();
      await files.leave();

      const transfer = await page.evaluateHandle((content) => {
        const data = new DataTransfer();
        data.items.add(new File([content], 'another-statement.xml'));
        return data;
      }, statementOf('2026-06-02'));
      const main = page.getByRole('main');
      for (const type of ['dragenter', 'dragover', 'drop'])
        await main.dispatchEvent(type, {dataTransfer: transfer});
      await expect(page.getByText('Drop to import')).toHaveCount(0);
      expect(sent.previews).toHaveLength(1);
      expect(uploads).toHaveLength(1);

      await files.reopen();
      await expect(files.importing).toBeVisible();
      await expect(files.sheet.getByText('3 files', {exact: true})).toBeVisible();
    } finally {
      release();
    }
    await expect(files.sheet.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
    expect(uploads).toHaveLength(1);
  });

  test('a busy import keeps the chosen files for another try, and a proxy size refusal reads as too large together', async ({
    page,
    freshAccount: _account,
  }) => {
    let previews = 0;
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports/preview`) previews++;
    });
    await outsideService(
      page,
      `${API_URL}/bank-imports/preview`,
      (route) => route.fulfill({status: 413, contentType: 'text/html', body: '<html>413</html>'}),
      {times: 1},
    );
    await errorReply(page, `${API_URL}/bank-imports/preview`, {
      status: 503,
      times: 1,
      body: {statusCode: 503, message: 'Busy.', code: 'import_busy', file: null},
    });
    const sent = await watchImportPosts(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 2));

    await expect(files.alert.getByText('Wisp is busy right now')).toBeVisible();
    await expect(files.alert).toContainText(
      'Try again in a moment. Nothing was imported. Your files are still chosen.',
    );

    await files.alert.getByRole('button', {name: 'Try again'}).click();
    await expect(files.alert.getByText('These files are too large together')).toBeVisible();
    await expect(files.alert).toContainText(
      'Import them in smaller batches. Nothing was imported.',
    );
    await expect(files.alert.getByRole('button', {name: 'Try again'})).toHaveCount(0);
    expect(previews).toBe(2);
    expect(sent.uploads).toHaveLength(0);
  });

  test('a server failure after Add data was left is told in a toast, Import a file reopens Check before you import with the name typed, and Try again imports the same files and settles the toast', async ({
    page,
    bankData,
  }) => {
    await bankData(holder);
    const renames: unknown[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        request.method() === 'PATCH' &&
        url.origin === API_URL &&
        /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/.test(url.pathname)
      )
        renames.push(request.postDataJSON());
    });
    const sent = await watchImportPosts(page);
    const {release, uploads} = await holdUploads(page, (route) => fulfillError(route, 500));
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 2));
    const name = files.sheet.getByRole('textbox', {name: 'Account name'});
    await name.fill('Example everyday account');
    try {
      await files.confirm();
      await expect(files.importing).toHaveAttribute('aria-disabled', 'true');
      await files.leave();
    } finally {
      release();
    }

    const failed = page.getByText("Couldn't import these files");
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, failed)).toBe(1);
    await files.reopen();
    await expect(files.alert).toHaveText(
      "Couldn't import these files. Something went wrong while importing these files. The account names are still here. Try again in a moment.",
    );
    await expect(toasts(page)).toBeHidden();
    await expect(files.checkHeading).toBeVisible();
    await expect(name).toHaveValue('Example everyday account');
    await files.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    await expect(toasts(page).filter({hasText: "Couldn't import these files"})).toBeHidden();
    expect(uploads.map((upload) => sentForm(upload).files)).toEqual([
      ['a.xml', 'b.xml'],
      ['a.xml', 'b.xml'],
    ]);
    expect(sent.previews).toHaveLength(1);
    expect(renames).toEqual([{alias: 'Example everyday account'}]);
  });

  test('a rename that fails after the import says so once, and the import stands', async ({
    page,
    bankData,
  }) => {
    await bankData(holder);
    await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {
      method: 'PATCH',
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 1));
    await files.sheet.getByRole('textbox', {name: 'Account name'}).fill('Example everyday account');
    await files.confirm();

    await expect(files.sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText("Couldn't rename Example Holder"))).toBe(1);
    await expect(
      page.getByText('The import is done. Rename the account on Accounts.'),
    ).toBeVisible();
  });

  test('a rename that fails once Add data was left is told after the summary', async ({
    page,
    bankData,
  }) => {
    await bankData(holder);
    await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {
      method: 'PATCH',
      body: {statusCode: 500, message: 'Internal server error'},
    });
    const {release} = await holdUploads(page);
    await page.clock.install();
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 1));
    await files.sheet.getByRole('textbox', {name: 'Account name'}).fill('Example everyday account');
    try {
      await files.confirm();
      await expect(files.importing).toBeVisible();
      await files.leave();
      await page.mouse.move(0, 0);
    } finally {
      release();
    }

    await expect(toasts(page)).toContainText('Imported 1 file');
    await page.clock.runFor(5_000);
    await toasts(page).getByRole('button', {name: 'Close'}).click();
    await page.mouse.move(0, 0);
    await expect(toasts(page)).toContainText("Couldn't rename Example Holder");
    await page.clock.runFor(5_000);
    await expect(toasts(page)).toContainText("Couldn't rename Example Holder");
  });

  test('Check brings back a file read after Add data was left, also after Add data was opened for something else', async ({
    page,
    freshAccount: _account,
  }) => {
    const release = await holdRequests(page, `${API_URL}/bank-imports/preview`, {method: 'POST'});
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 1));
    try {
      await files.leave();
      await setToastsPaused(page, true);
    } finally {
      release();
    }
    const check = toasts(page).getByRole('button', {name: 'Check'});
    await expect(check).toBeVisible();

    await addDataPage(page).openConnect();
    await files.leave();
    await expect(check).toBeVisible();
    await files.open();
    await files.leave();

    await check.click();
    await expect(files.checkHeading).toBeVisible();
    await expect(files.importButton).toBeEnabled();
    await expect(toasts(page)).toBeHidden();
  });

  test("files dropped after a failed import close that failure's message", async ({
    page,
    freshAccount: _account,
  }) => {
    const {release} = await holdUploads(page, (route) => fulfillError(route, 500));
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 1));
    try {
      await files.confirm();
      await expect(files.importing).toHaveAttribute('aria-disabled', 'true');
      await files.leave();
      await setToastsPaused(page, true);
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText("Couldn't import these files");

    await files.drop(page.getByRole('main'), [
      {name: 'dropped.xml', content: statementOf('2026-04-02')},
    ]);
    await expect(files.checkHeading).toBeVisible();
    await expect(toasts(page)).toBeHidden();
  });

  test('a connection lost before the files arrive keeps Check before you import for another try', async ({
    page,
    freshAccount: _account,
  }) => {
    const lost = await loseReplies(page, `${API_URL}/bank-imports`, {
      method: 'POST',
      arrives: false,
      times: 1,
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(THREE.slice(0, 2));
    await files.confirm();

    await expect(files.alert).toHaveText(
      "Couldn't import these files. The connection was lost. The account names are still here. Try again in a moment.",
    );
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(files.checkHeading).toBeVisible();
    await files.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    expect(lost).toHaveLength(1);
  });

  test('an import that arrived while its reply was lost shows its summary under the typed name, and is sent once', async ({
    page,
    freshAccount: _account,
  }) => {
    const files = await openCheck(page);
    await files.foundAccounts.getByRole('textbox').fill('Example household account');
    const sent = await importWithLostReply(page);

    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    await expect(files.wentTo).toContainText('Example household account');
    expect(sent).toHaveLength(1);
  });

  test('when the imports cannot be read after a lost reply, Try again looks for the import before sending it again', async ({
    page,
    freshAccount: _account,
  }) => {
    const files = await openCheck(page);
    await errorReply(page, `${API_URL}/bank-imports`, {method: 'GET', times: 1});
    const sent = await importWithLostReply(page);

    await expect(files.alert).toHaveText(
      'The connection was lost. The import may have gone through. The account names are still here. Try again to find out.',
    );
    await files.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    expect(sent).toHaveLength(1);
  });
});

test.describe('worst-case import sizes on phones, against a mocked API', () => {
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

  const LONG_NAME =
    `${'example-bank-statement-current-account-'.repeat(3)}v3`.slice(0, 86) + '.xml';
  const LONG_ACCOUNT = 'Household shared everyday spending account with a long alias';

  async function mockLongAccounts(page: Page) {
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
  }

  type ImportLists = {
    doubtfulRows?: BankImportDoubtfulRow[];
    neverSentRows?: BankImportNeverSentRow[];
  };
  const DOUBTFUL_ROWS = Array.from({length: 40}, (_, index): BankImportDoubtfulRow => ({
    id: `00000000-0000-4000-8000-0000000008${String(index).padStart(2, '0')}`,
    bankAccountId: CHECKING.id,
    row: fileRow({
      date: '2026-10-01',
      amount: '-1234567.89',
      description: `${LONG_ACCOUNT} payment ${index}`,
    }),
    candidates: [
      candidate({
        id: `00000000-0000-4000-8000-0000000009${String(index).padStart(2, '0')}`,
        date: '2026-10-01',
        amount: '-1234567.89',
        description: LONG_ACCOUNT,
      }),
    ],
    importedTransactionId: null,
  }));
  const NEVER_SENT_ROWS = Array.from({length: 60}, (_, index): BankImportNeverSentRow => ({
    id: `00000000-0000-4000-8000-0000000007${String(index).padStart(2, '0')}`,
    kind: 'not_in_bank',
    bankAccountId: CHECKING.id,
    row: {
      ...fileRow({
        date: '2026-10-01',
        amount: '-1234567.89',
        description: `${LONG_ACCOUNT} ${index}`,
      }),
      counterpartyName: index < 5 ? LONG_ACCOUNT : null,
    },
  }));

  async function mockWorstCaseImport(
    page: Page,
    {held, ...lists}: {held?: Promise<void>} & ImportLists = {},
  ) {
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
    await mockLongAccounts(page);
    await mockFileImport(page, {
      imports: [worst],
      ...lists,
      uploads: [
        async (route, api) => {
          await held;
          await created(worst)(route, api);
        },
      ],
    });
  }

  const dropTwelve = (dialog: Locator) =>
    dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles(
        Array.from({length: 12}, (_, index) => statement(`${index}${LONG_NAME.slice(1)}`)),
      );

  async function importTwelve(page: Page, lists: ImportLists) {
    await mockWorstCaseImport(page, lists);
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dropTwelve(dialog);
    await importFound(dialog);
    await expect(dialog.getByRole('heading', {name: 'Imported 12 files'})).toBeVisible();
    return dialog;
  }

  test('keeps Accounts inside 390px and 320px, and the empty import inside 320px', async ({
    page,
  }) => {
    expect(LONG_NAME).toHaveLength(90);
    expect(LONG_ACCOUNT).toHaveLength(60);
    await page.setViewportSize({width: 390, height: 844});
    await mockLongAccounts(page);
    await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
    await mockApi<BankImportLayout[]>(page, `${API_URL}/bank-imports/layouts`, []);
    await page.goto('/accounts');
    await expect(accountsPage(page).accounts).toHaveCount(2);

    for (const width of [390, 320]) {
      await page.setViewportSize({width, height: 700});
      await expectNoHorizontalOverflow(page);
    }

    const dialog = await openImport(page);
    await expect(statementImport(page).dropArea).toHaveCount(0);
    const choose = dialog.getByRole('button', {name: 'Choose file', exact: true});
    expect((await boxOf(choose)).width).toBeGreaterThan(250);
  });

  test('keeps the check of twelve long-named files and their pending import inside 320px, until they are imported', async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await mockWorstCaseImport(page, {held});
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dropTwelve(dialog);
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
  });

  test('keeps the import summary, its balance field and its rows not added inside 320px', async ({
    page,
  }) => {
    const dialog = await importTwelve(page, {neverSentRows: NEVER_SENT_ROWS});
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
  });

  test('keeps the review of 40 possible duplicates inside 320px', async ({page}) => {
    const dialog = await importTwelve(page, {doubtfulRows: DOUBTFUL_ROWS});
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
