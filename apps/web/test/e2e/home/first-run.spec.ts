import type {Locator, Page} from '@playwright/test';
import type {Account, BankImportList, ErrorResponse} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataPage,
  expect,
  home,
  sidebar,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  FILE_IMPORT_OFF,
  errorReply,
  fulfillJson,
  holdRequests,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectInsideViewport, sentForm} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  gapBetween,
  layoutShifts,
} from '../../utils/layout';
import {placedOn, recordPlaces} from '../../utils/placed';
import {refocus} from '../../utils/saved-data';
import {camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';
import type {BankData} from '../../utils/trends';

const STATEMENT = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>',
  '<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-03-11T00:00:00</CreDtTm></GrpHdr>',
  '<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>',
  '<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>',
  ...[
    ['12.50', 'DBIT', '2026-03-02', 'Example Shop'],
    ['2500.00', 'CRDT', '2026-03-04', 'Example Employer'],
    ['4.20', 'DBIT', '2026-03-10', 'Example Cafe'],
  ].map(
    ([amount, indicator, day, info]) =>
      `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${indicator}</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${info}</AddtlNtryInf></Ntry>`,
  ),
  '</Stmt></BkToCstmrStmt></Document>',
].join('');
const FILE = {
  name: 'example-statement.xml',
  mimeType: 'application/xml',
  buffer: Buffer.from(STATEMENT),
};

const TWELVE_CURRENCIES = 'EUR USD GBP CHF SEK NOK DKK PLN CZK HUF RON AUD'.split(' ');

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

async function openHome(page: Page) {
  const importList = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/bank-imports' && response.ok(),
  );
  await page.goto('/');
  await importList;
}

const statementTransfer = (page: Page) =>
  page.evaluateHandle(
    ({name, content}) => {
      const data = new DataTransfer();
      data.items.add(new File([content], name));
      return data;
    },
    {name: FILE.name, content: STATEMENT},
  );

async function dropOn(page: Page, area: Locator) {
  const transfer = await statementTransfer(page);
  await area.dispatchEvent('dragenter', {dataTransfer: transfer});
  await area.dispatchEvent('dragover', {dataTransfer: transfer});
  await area.dispatchEvent('drop', {dataTransfer: transfer});
}

async function dropIsHandled(page: Page) {
  const transfer = await statementTransfer(page);
  return page
    .getByRole('main')
    .evaluate(
      (main, dataTransfer) =>
        !main.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer})),
      transfer,
    );
}

const IMPORTS = `${API_URL}/bank-imports`;

const SECTION_SPACE = 32;
const PHONE_HEADER_LINE = 1;
const dropHint = 'Already have the file? Drop it anywhere on this page.';
const dropArea = (sheet: Locator) => sheet.getByRole('button', {name: /^Choose files/});

async function pickAbnAmro(sheet: Locator) {
  await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
  await sheet.getByRole('option', {name: 'ABN AMRO'}).click();
  await expect(sheet.getByRole('list', {name: 'How to get the file from ABN AMRO'})).toBeVisible();
}

async function checkAndImport(sheet: Locator) {
  await expect(sheet.getByRole('heading', {name: 'Check before you import'})).toBeVisible();
  await expect(sheet.getByText('3 transactions · 2 Mar – 10 Mar 2026')).toBeVisible();
  const found = sheet
    .getByRole('listitem')
    .filter({has: sheet.page().getByRole('textbox', {name: /^Account name/})});
  await expect(found).toHaveCount(1);
  await expect(found).toContainText('New');
  await expect(found).toContainText('EUR · 3 transactions');
  const name = found.getByRole('textbox', {name: 'Account name'});
  await expect(name).toHaveValue('NL91 ABNA 0417 1643 00');
  await name.fill('Example current account');
  await expect(sheet.getByText('No transactions are saved until you import.')).toBeVisible();
  await sheet.getByRole('button', {name: 'Import 3 transactions'}).click();
}

async function expectImportedRows(page: Page) {
  const {latest} = home(page);
  await expect(latest.getByRole('listitem')).toHaveCount(3);
  await expect(latest).toContainText('Example Cafe');
}

async function expectResultThenFilledHome(page: Page) {
  const {root, heading} = addDataPage(page);
  await expect(heading('Statement imported')).toBeFocused();
  await expect(root.getByText('3 transactions', {exact: true})).toBeVisible();
  await expect(root.getByRole('form', {name: 'Balance today'})).toBeVisible();
  await expect(
    root.getByRole('switch', {name: 'Remind me every month to add the next file'}),
  ).toBeVisible();
  await expect(root.getByRole('button', {name: 'Remove import'})).toBeVisible();
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await root.getByRole('button', {name: 'Go to Home'}).click();
  await expect(root).toBeHidden();
  const main = page.getByRole('main');
  const needs = main.getByRole('region', {name: 'Needs you', exact: true});
  await expect(needs.getByRole('listitem').nth(0)).toContainText(/^3 uncategorized transactions/);
  await expect(needs.getByRole('listitem').nth(1)).toContainText(/^Set an import reminder/);
  await expectImportedRows(page);
}

test.describe('First run', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

  test.use({viewport: {width: 1440, height: 900}});

  test("a new account's empty Home shows its outline, out of reach, under one message that offers a dropped file", async ({
    page,
    freshAccount: _account,
  }) => {
    await openHome(page);

    await expect(home(page).emptyStateTitle).toBeVisible();
    await expect(page.getByText(dropHint)).toBeVisible();
    const {outline} = home(page);
    for (const text of ['Spending', 'By category', 'Coming up', 'Latest transactions', '1 Dec'])
      await expect(
        page.locator('[data-outline=still]').getByText(text, {exact: true}).first(),
      ).toBeVisible();
    for (const part of await page.locator('[data-outline]').all()) {
      expect(await part.innerText()).not.toMatch(/\d[.,]\d|[€$£]/);
      await expect(part).toHaveAttribute('aria-hidden', 'true');
    }
    await expect(home(page).spending).toHaveCount(0);
    await page.getByRole('main').getByRole('button', {name: 'Connect a bank'}).focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-outline] :focus')).toHaveCount(0);
    await expect
      .poll(() => gapBetween(page.getByText(dropHint), outline))
      .toBeGreaterThanOrEqual(32);
    await page.setViewportSize({width: 390, height: 844});
    await expect
      .poll(() => gapBetween(home(page).phoneBalance, home(page).emptyStateTitle))
      .toBeCloseTo(SECTION_SPACE + PHONE_HEADER_LINE, 0);
    await expectAccessible(page);
  });

  for (const {path, name} of [
    {path: '/', name: 'Home'},
    {path: '/trends', name: 'Trends'},
  ])
    test(`an empty ${name} offers nothing before Wisp knows importing is off, then Add data and Connect a bank`, async ({
      page,
      freshAccount: _account,
    }) => {
      const main = page.getByRole('main');
      const title = main.getByRole('heading', {name: 'No data yet'});
      const release = await holdRequests(page, IMPORTS, {
        method: 'GET',
        then: (route) => fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404),
      });
      try {
        const connections = page.waitForResponse(`${API_URL}/bank-connections`);
        await page.goto(path);
        await (await connections).finished();
        await expect(main.locator('[aria-busy="true"]').first()).toBeVisible();
        await expect(title).toHaveCount(0);
        expect(await dropIsHandled(page)).toBe(true);
      } finally {
        release();
      }
      await expect(title).toBeVisible({timeout: 1_500});
      await expect(main.getByRole('button', {name: 'Add data'})).toBeVisible();
      await expect(main.getByRole('button', {name: 'Add a statement'})).toHaveCount(0);
      await expect(page.getByText(dropHint)).toHaveCount(0);
      expect(await dropIsHandled(page)).toBe(true);
      await expect(addDataPage(page).root).toHaveCount(0);
      await main.getByRole('button', {name: 'Connect a bank', exact: true}).click();
      await expect(addDataPage(page).heading('Find your bank')).toBeVisible();
    });

  for (const {tab, path, answers, shapes} of [
    {tab: 'Spending', path: '/trends', answers: ['period-spending'], shapes: 1},
    {
      tab: 'Balance',
      path: '/trends?view=balance',
      answers: ['spending-pace', 'balance-trend'],
      shapes: 1,
    },
  ])
    test(`an empty Trends, on ${tab}, keeps one loading shape until its page stands`, async ({
      page,
      freshAccount: _account,
    }) => {
      const main = page.getByRole('main');
      const shape = async () => ({
        headings: await main.getByRole('heading').allTextContents(),
        loading: await main.locator('[aria-busy="true"]').count(),
      });
      const reads = await holdRequests(page, /\/bank-transactions\//);
      const imports = await holdRequests(page, IMPORTS, {method: 'GET'});
      try {
        const answered = Promise.all(
          [...answers, 'bank-connections'].map((read) =>
            page.waitForResponse((response) => response.url().includes(`/${read}`)),
          ),
        );
        await page.goto(path);
        await expect(main.getByRole('heading', {name: 'Trends', exact: true})).toBeVisible();
        await expect.poll(async () => (await shape()).loading).toBeGreaterThanOrEqual(shapes);
        const before = await shape();
        reads();
        await answered;
        await nextFrames(page);
        expect(await shape()).toEqual(before);
      } finally {
        reads();
        imports();
      }
      await expect(main.getByRole('heading', {name: 'No data yet'})).toBeVisible();
      await expect(main.locator('[aria-busy="true"]')).toHaveCount(0);
    });

  for (const {name, path, shown, last = shown} of [
    {name: 'Home', path: '/', shown: 'Needs you'},
    {name: 'Spending', path: '/trends', shown: 'Trends', last: 'Merchant'},
    {name: 'Left over', path: '/trends?view=left-over', shown: 'Trends'},
    {name: 'a category', path: '/trends/categories/GROCERIES', shown: 'Groceries'},
  ])
    test(`${name} without data stays grey and unannounced while its figures answer before the bank connections`, async ({
      page,
      freshAccount: _account,
    }) => {
      const main = page.getByRole('main');
      const shape = async () => ({
        text: await main.innerText(),
        loading: await main.locator('[aria-busy="true"]').count(),
      });
      await page.clock.install();
      const figures = await holdRequests(page, /\/bank-transactions\//);
      const connections = await holdRequests(page, `${API_URL}/bank-connections`);
      try {
        await page.goto(path);
        await expect(main.getByRole('heading', {name: shown, exact: true})).toBeVisible();
        await expect(main.getByText(last, {exact: true}).first()).toBeVisible();
        await expect.poll(async () => (await shape()).loading).toBeGreaterThan(0);
        await page.clock.fastForward(2000);
        const before = await shape();
        const reads = [...figures.held];
        figures();
        await Promise.all(reads.map(async (read) => (await read.response())!.finished()));
        await nextFrames(page);
        expect(await shape()).toEqual(before);
      } finally {
        figures();
        connections();
      }
      await expect(main.getByRole('heading', {name: 'No data yet'})).toBeVisible();
      await expect(main.getByText(/has loaded$/)).toHaveCount(0);
    });

  test('while the bank connections keep failing, Trends keeps saying it has no data as they are read again', async ({
    page,
    freshAccount: _account,
  }) => {
    const main = page.getByRole('main');
    await errorReply(page, `${API_URL}/bank-connections`);
    await page.goto('/trends');
    const loading = main.locator('[aria-busy="true"]');
    await expect(main.getByText(/^No data for/)).toBeVisible();
    await expect(loading).toHaveCount(0);
    const again = await holdRequests(page, `${API_URL}/bank-connections`);
    try {
      await refocus(page);
      await expect.poll(() => again.held.length).toBeGreaterThan(0);
      await nextFrames(page);
      await expect(main.getByText(/^No data for/)).toBeVisible();
      await expect(loading).toHaveCount(0);
    } finally {
      again();
    }
  });

  test('an empty Home whose answer about importing is slow offers Add data and Connect a bank, and nothing changes when it arrives', async ({
    page,
    freshAccount: _account,
  }) => {
    const main = page.getByRole('main');
    const addData = main.getByRole('button', {name: 'Add data'});
    const connect = main.getByRole('button', {name: 'Connect a bank', exact: true});
    const offers = async () => ({
      addData: await boxOf(addData),
      connect: await boxOf(connect),
      outline: await boxOf(home(page).outline),
    });
    const release = await holdRequests(page, IMPORTS, {method: 'GET'});
    try {
      await page.goto('/');
      await expect(home(page).emptyStateTitle).toBeVisible();
      await expect(addData).toBeVisible();
      await expect(connect).toBeVisible();
      await expect(page.getByText(dropHint)).toHaveCount(0);
      const before = await offers();
      const answered = page.waitForResponse(IMPORTS);
      release();
      await (await answered).finished();
      await nextFrames(page);
      expect(layoutShifts(before, await offers())).toEqual([]);
    } finally {
      release();
    }
    await expect(page.getByText(dropHint)).toHaveCount(0);
    await addData.click();
    await expect(
      addDataPage(page).root.getByRole('button', {name: /^Import statements/}),
    ).toBeVisible();
  });

  test("Add a statement on the empty Home opens Add data, which shows the picked bank's steps", async ({
    page,
    freshAccount: _account,
  }) => {
    await openHome(page);
    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).press('Enter');
    const sheet = addDataPage(page).root;
    await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
    await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeFocused();
    await expectAccessible(page);
    await pickAbnAmro(sheet);
    await animationsSettled(sheet);
    await expectAccessible(page);
  });

  test("a file dropped after picking the bank goes through Check before you import, imports with the bank's id, shows its result and fills Home", async ({
    page,
    freshAccount: _account,
  }) => {
    const release = await holdRequests(page, IMPORTS, {method: 'POST'});
    await openHome(page);
    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
    const sheet = addDataPage(page).root;
    await pickAbnAmro(sheet);

    try {
      await dropOn(page, dropArea(sheet));
      await expect(sheet.getByRole('heading', {name: 'Check before you import'})).toBeVisible();
      await expectAccessible(page);
      await checkAndImport(sheet);
      await expect(sheet.getByRole('heading', {name: 'Building your Home'})).toBeVisible();
      await expect(sheet.getByText(FILE.name).first()).toBeAttached();
    } finally {
      release();
    }

    await expectResultThenFilledHome(page);
    await expectAccessible(page);
    expect(release.held).toHaveLength(1);
    expect(sentForm(release.held[0])).toMatchObject({
      files: [FILE.name],
      fields: {bankId: 'abn-amro'},
    });

    await page.reload();
    await expectImportedRows(page);

    const {imports} = (await (await page.request.get(IMPORTS)).json()) as BankImportList;
    for (const {id} of imports)
      expect(
        (await page.request.delete(`${IMPORTS}/${id}`, {headers: APP_ORIGIN_HEADERS})).ok(),
      ).toBe(true);
    for (const [path, title] of [
      ['/', 'No data yet'],
      ['/transactions', 'No transactions yet'],
      ['/trends', 'No data yet'],
      ['/upcoming', 'No bills found yet'],
      ['/accounts', 'No accounts yet'],
    ]) {
      await page.goto(path);
      await expect(page.getByRole('region', {name: title})).toBeVisible();
      await expect(home(page).outline).toHaveAttribute('data-outline', 'still');
    }
  });

  test('at 1440px, a first import of twelve accounts that fails shows the reason and Try again on the check', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 700});
    await errorReply(page, IMPORTS, {
      method: 'POST',
      times: 1,
      body: {statusCode: 500, message: 'Server error'},
    });
    await openHome(page);
    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
    const addData = addDataPage(page);
    await pickAbnAmro(addData.root);
    await addData.root.getByTestId('bank-import-file-input').setInputFiles(
      TWELVE_CURRENCIES.map((currency) =>
        statementFile(
          `statement-${currency}.xml`,
          camt053({
            currency,
            entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Shop'}],
          }),
        ),
      ),
    );
    await expect(addData.root.getByRole('textbox', {name: /^Account name/})).toHaveCount(12);
    await addData.root.getByRole('button', {name: 'Import 12 transactions'}).click();

    const failure = addData.root
      .getByRole('alert')
      .filter({hasText: "Couldn't import these files"});
    await expect(failure).toBeVisible();
    await expectInsideViewport(page, failure);
    const again = addData.root.getByRole('button', {name: 'Try again'});
    await expectInsideViewport(page, again);
    await again.click();
    await expect(addData.heading('Statements imported')).toBeFocused();
  });

  test('a first import that finishes while another step is open shows its result, and Go to Home leads to the filled Home', async ({
    page,
    freshAccount: _account,
  }) => {
    const release = await holdRequests(page, IMPORTS, {method: 'POST'});
    await openHome(page);
    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
    const addData = addDataPage(page);
    await pickAbnAmro(addData.root);
    try {
      await dropOn(page, dropArea(addData.root));
      await checkAndImport(addData.root);
      await expect(addData.heading('Building your Home')).toBeVisible();
      await addData.leave();
      await page.getByRole('main').getByRole('button', {name: 'Connect a bank'}).click();
      await expect(addData.heading('Find your bank')).toBeVisible();
    } finally {
      release();
    }
    await toasts(page)
      .filter({hasText: 'Statement imported'})
      .getByRole('button', {name: 'View'})
      .click();
    await expect(addData.heading('Statement imported')).toBeVisible();
    await addData.root.getByRole('button', {name: 'Go to Home'}).click();
    await expect(addData.root).toBeHidden();
    await expectImportedRows(page);
  });
});

test.describe('First run on an iPhone', () => {
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block', userAgent: IPHONE_SAFARI});

  test('chooses the file from the bank’s website, sees the result and fills Home the same way, then offers to install last', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const sent = await holdRequests(page, IMPORTS, {method: 'POST'});
    await openHome(page);
    await expect(home(page).emptyStateTitle).toBeVisible();
    await expect(page.getByText(dropHint)).toHaveCount(0);

    await page.getByRole('main').getByRole('button', {name: 'Add a statement'}).click();
    const sheet = addDataPage(page).root;
    await pickAbnAmro(sheet);
    await expect(sheet.getByRole('list', {name: 'How to get the file from ABN AMRO'})).toHaveText(
      /^In the ABN AMRO app: /,
    );
    await sheet.getByRole('button', {name: 'On a computer instead'}).click();
    await expect(
      sheet.getByRole('list', {name: 'On a computer'}).getByRole('listitem'),
    ).toHaveCount(4);
    await expect(dropArea(sheet)).toHaveCount(0);
    const choose = sheet.getByRole('button', {name: 'Choose file', exact: true});
    expect((await boxOf(choose)).width).toBeGreaterThan(300);
    const chooser = page.waitForEvent('filechooser');
    await choose.click();
    await (await chooser).setFiles([FILE]);

    const {heading} = addDataPage(page);
    const check = heading('Check before you import');
    await expect(check).toBeVisible();
    await animationsSettled(sheet);
    const {y: titleAt} = await boxOf(check);
    try {
      await checkAndImport(sheet);
      await expect(heading('Building your Home')).toBeVisible();
      await animationsSettled(sheet);
      expect((await boxOf(heading('Building your Home'))).y).toBeCloseTo(titleAt, 0);
    } finally {
      sent();
    }
    await expectResultThenFilledHome(page);
    expect(sentForm(sent.held[0]).fields).toMatchObject({bankId: 'abn-amro'});
    await expect(
      page
        .getByRole('main')
        .getByRole('region', {name: 'Needs you', exact: true})
        .getByRole('listitem')
        .last(),
    ).toContainText('Add Wisp to your Home Screen');
  });
});

test.describe('First run without bank sync', () => {
  test.use({serviceWorkers: 'block'});

  test.beforeEach(async ({page, freshAccount: _account}) => {
    await stackSetting(page, `${API_URL}/accounts/me`, async (route) => {
      const response = await route.fetch();
      const account = (await response.json()) as Account;
      await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
    });
  });

  test('offers a statement file first on the empty Home at 320px, and connecting a bank beside it', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/');

    await expect(home(page).emptyStateTitle).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('button', {name: 'Add a statement'}),
    ).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('button', {name: 'Connect a bank'}),
    ).toBeVisible();
    await expect(home(page).outline).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto('/settings/notifications');
    await expect(page.getByRole('region', {name: 'Emails'})).toContainText(
      'After you import a statement, you can turn on a reminder for its account here.',
    );
    await expectNoHorizontalOverflow(page);
  });

  for (const {name, path, button} of [
    {name: 'the empty Home', path: '/', button: 'Connect a bank'},
    {name: 'the empty Trends', path: '/trends', button: 'Connect a bank'},
    {name: 'the empty Transactions', path: '/transactions', button: 'Connect a bank'},
    {name: 'the empty Accounts', path: '/accounts', button: 'Connect a bank'},
    {name: 'Add data', path: '/add-data', button: /^Connect a bank/},
  ])
    test(`Connect a bank on ${name} opens Plan without asking for the banks, and one Back returns`, async ({
      page,
    }) => {
      const bankLists: string[] = [];
      page.on('request', (request) => {
        if (request.url().endsWith('/bank-connections/aspsps')) bankLists.push(request.url());
      });
      await page.goto(path);
      const connect = page.getByRole('main').getByRole('button', {name: button});
      await connect.click();
      await expect(page).toHaveURL(/\/settings\/plan$/);
      await expect(
        page.getByText("Bank sync isn't available yet. You can import statement files until then."),
      ).toBeVisible();
      await expect(
        page.getByRole('main').getByRole('button', {name: 'Connect a bank'}),
      ).toHaveCount(0);
      await page.goBack();
      await expect(connect).toBeFocused();
      expect(bankLists).toEqual([]);
    });

  test('Import a statement file on Plan leads through Add data to its result, back to Plan and to a filled Home', async ({
    page,
  }) => {
    await page.goto('/settings/plan');
    const importFile = page.getByRole('button', {name: 'Import a statement file'});
    await importFile.click();
    const sheet = addDataPage(page).root;
    await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
    await page.goBack();
    await expect(importFile).toBeVisible();
    await importFile.click();
    await pickAbnAmro(sheet);
    const choosing = page.waitForEvent('filechooser');
    await sheet.getByRole('button', {name: 'Choose files'}).click();
    await (await choosing).setFiles(FILE);
    await checkAndImport(sheet);
    await expect(addDataPage(page).heading('Statement imported')).toBeFocused();
    await sheet.getByRole('button', {name: 'Back to Settings'}).click();
    await expect(importFile).toBeVisible();
    await sidebar(page).link('Home').click();
    await expectImportedRows(page);
  });

  test('Plan offers no import while importing is off', async ({page}) => {
    await stackSetting(page, IMPORTS, (route) =>
      fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404),
    );
    await page.goto('/settings/plan');
    await expect(page.getByText(/^Bank sync isn't available yet/)).toBeVisible();
    await expect(page.getByRole('button', {name: 'Import a statement file'})).toHaveCount(0);
  });
});

test.describe('Home while a new bank fetches', () => {
  test.use({timezoneId: 'Europe/Amsterdam', named: false, serviceWorkers: 'block'});

  const fetchSecondBank = async (page: Page, bankData: BankData) => {
    await bankData({bankName: 'Example Second Bank', accounts: [{}]});
    await transformBankConnections(page, (connections) =>
      connections.map((connection) =>
        connection.aspspName === 'Example Second Bank'
          ? {...connection, lastSyncedAt: null, lastSuccessfulSyncAt: null, syncStatus: 'IDLE'}
          : connection,
      ),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
  };

  test('with payments in a hidden account alone, Home shows its sections and lists them', async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          hidden: true,
          transactions: [paid('2026-11-02', '-11.00', 'Example Market', 'GROCERIES')],
        },
      ],
    });
    await fetchSecondBank(page, bankData);
    await expect(home(page).latest.getByRole('listitem')).toContainText('Example Market');
    await expect(home(page).section('By category')).toBeVisible();
  });

  test('with a year of payments and a second bank on its first fetch, a repeat visit shows Home in every frame', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await fetchSecondBank(page, bankData);
    const {figure, latest} = home(page);
    await expect(figure).toHaveText('€1,200.00');
    await expect(latest.getByRole('listitem').first()).toBeVisible();
    await recordPlaces(page);
    const lists = await holdRequests(page, '**/bank-transactions?**');
    try {
      await page.reload();
      await expect(home(page).balance).toContainText('€');
      await expect(figure).toHaveText('€1,200.00');
    } finally {
      lists();
    }
    await expect(latest.getByRole('listitem').first()).toBeVisible();
    const shown = (await placedOn(page)).map(({what}) => what);
    expect(
      shown.filter((what) => what.startsWith('Example Bank is sending your transactions')),
    ).toEqual([]);
  });

  test('waits for the first fetch over a sweeping outline, then fills in, says so once, and keeps the focus', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    let fetched = false;
    await transformBankConnections(page, (connections) =>
      fetched
        ? connections
        : connections.map((connection) => ({
            ...connection,
            lastSyncedAt: null,
            lastSuccessfulSyncAt: null,
            syncStatus: 'RATE_LIMITED',
          })),
    );
    const release = await holdRequests(page, '**/bank-transactions/stands-out?**');
    await page.clock.install({time: HOME_NOW});
    await page.goto('/');

    await expect(
      page.getByRole('heading', {name: 'Example Bank is sending your transactions'}),
    ).toBeVisible();
    await expect(home(page).outline).toHaveAttribute('data-outline', 'sweep');
    const announced = page.getByRole('main').getByRole('status');
    await expect(announced).toHaveText(['Example Bank is sending your transactions']);
    await expect(home(page).spending).toHaveCount(0);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Home');
    await expect(home(page).latest.getByRole('listitem')).toHaveCount(0);
    expect(
      await gapBetween(
        home(page).section('Example Bank is sending your transactions'),
        home(page).outline,
      ),
    ).toBeCloseTo(32);

    await page.setViewportSize({width: 390, height: 844});
    await expect
      .poll(() =>
        gapBetween(
          home(page).phoneBalance,
          home(page).section('Example Bank is sending your transactions'),
        ),
      )
      .toBeCloseTo(SECTION_SPACE + PHONE_HEADER_LINE, 0);
    await page.setViewportSize({width: 1280, height: 720});
    const addData = page.getByRole('main').getByRole('button', {name: 'Add data'});
    await addData.focus();

    await bankData(homeBankData());
    fetched = true;
    try {
      await page.clock.runFor(5_000);
      await expect(home(page).figure).toHaveText('€1,200.00');
      await page.clock.runFor(2_500);
      await expect(home(page).section('Stands out this month')).toBeVisible();
      await expect(announced.first()).toHaveText('');
      await expect(announced.filter({hasText: 'Home has loaded'})).toHaveCount(0);
    } finally {
      release();
    }
    await expect(
      page.getByRole('heading', {name: 'Example Bank is sending your transactions'}),
    ).toHaveCount(0);
    await expect(announced.filter({hasText: 'Home has loaded'})).toHaveCount(1);
    await expect(addData).toBeFocused();
    await expect(home(page).outline).toHaveCount(0);
  });

  test("names a bank that has sent nothing for a day, in Accounts' own words, over an outline that stands still", async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{}]});
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        createdAt: new Date(HOME_NOW.getTime() - 25 * 60 * 60_000).toISOString(),
        lastSyncedAt: null,
        lastSuccessfulSyncAt: null,
        syncStatus: 'RATE_LIMITED',
      })),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expect(
      page.getByRole('region', {name: 'No transactions from Example Bank yet'}),
    ).toContainText('Automatic sync is rate-limited. It retries on its own.');
    await expect(home(page).outline).toHaveAttribute('data-outline', 'still');
  });
});
