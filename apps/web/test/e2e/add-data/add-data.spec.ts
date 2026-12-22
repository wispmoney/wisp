import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {
  API_URL,
  accountsPage,
  addDataSheet,
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {holdRequests, mockFileImportOff} from '../../utils/api-mocks';
import {boxOf, expectLoaded} from '../../utils/layout';
import {importStatements, statementFile} from '../../utils/statement-files';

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

const ONE_TRANSACTION: TestBankDataRequest = {
  accounts: [{transactions: [{amount: '-4.00', bookingDate: '2026-09-01'}]}],
};

async function withImportOn(page: Page, load: () => Promise<unknown>) {
  const importList = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/bank-imports' && response.ok(),
  );
  await load();
  await importList;
}

const openWithImportOn = (page: Page, path: string) => withImportOn(page, () => page.goto(path));

const importStart = (page: Page) =>
  addDataSheet(page).root.getByRole('heading', {name: 'Which bank is the file from?'});

async function closeImport(page: Page) {
  await expect(importStart(page)).toBeVisible();
  const {root: sheet} = addDataSheet(page);
  await sheet.getByRole('button', {name: 'Close'}).click();
  await expect(sheet).toBeHidden();
}

async function expectNothingOpenOnHome(page: Page) {
  await home(page).arrived();
  await expectLoaded(page);
  await sidebar(page).link('Accounts').click();
  await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  await expectLoaded(page);
  await expect(addDataSheet(page).root).toHaveCount(0);
}

test.describe('Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

  test('a statement dropped on Accounts while the sheet loads imports in the Add data sheet, which stays on Accounts', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openWithImportOn(page, '/accounts');
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    const release = await holdRequests(page, '**/assets/add-data-sheet-*.js', {
      then: (route) => route.continue(),
    });

    const files = statementImport(page);
    const sheet = addDataSheet(page).root;
    try {
      await files.drop(page.getByRole('main'), [
        {name: 'example-statement.xml', content: STATEMENT},
      ]);
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(sheet).toHaveCount(0);
      await sidebar(page).addData.click();
    } finally {
      release();
    }
    await expect(files.checkHeading).toBeVisible();
    await files.confirm();
    await expect(sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    await expect(files.fact('New transactions')).toContainText('3');
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThan(720);
    expect(Math.round(box.y)).toBe(8);
    expect(Math.round(box.height)).toBe(900 - 16);
    await expect(page).toHaveURL(/\/accounts$/);
    await sheet.getByRole('button', {name: 'Done'}).click();
    await expect(sheet).toBeHidden();
  });

  test("an imported statement's account shows on Accounts as imported up to its last day", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    await sidebar(page).link('Accounts').click();
    const accounts = accountsPage(page);
    await expect(accounts.accounts).toHaveCount(1);
    await expect(accounts.main.getByText('Imported · up to 10 Mar')).toBeVisible();
    await expect(accounts.main.getByRole('button', {name: 'Import a newer file'})).toBeVisible();
  });

  test("an imported statement's import shows in Settings › Data with what it added", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await page.goto('/settings/data');
    await expect(
      page.getByRole('region', {name: 'Imports'}).getByRole('button', {name: /3 new/}),
    ).toBeVisible();
  });

  test('a file Wisp cannot read is refused inside the sheet, and nothing is imported', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openWithImportOn(page, '/trends');
    await statementImport(page).drop(page.getByRole('main'), [
      {name: 'holiday-photo.heic', content: 'not a statement'},
    ]);

    const sheet = addDataSheet(page).root;
    const alert = sheet.getByRole('alert');
    await expect(alert).toContainText("Wisp can't read this file");
    await expect(alert).toContainText('Nothing was imported.');
    await sheet.getByRole('button', {name: 'Close'}).click();

    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
  });
});

test.describe('The import address', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', viewport: {width: 1440, height: 900}});

  for (const {device, viewport} of [
    {device: 'a phone', viewport: {width: 390, height: 844}},
    {device: 'desktop', viewport: {width: 1440, height: 900}},
  ]) {
    test(`opens the import over Home on ${device}`, async ({page, bankData}) => {
      await page.setViewportSize(viewport);
      await bankData(ONE_TRANSACTION);
      await page.goto('/import');
      await expect(importStart(page)).toBeVisible();
      await expect(page).toHaveURL('/');
    });
  }

  test('Back after closing the import leads to Home, then to the page before it', async ({
    page,
    bankData,
  }) => {
    await bankData(ONE_TRANSACTION);
    await openWithImportOn(page, '/trends');
    await page.goto('/import');
    await closeImport(page);

    await sidebar(page).link('Accounts').click();
    await expect(page).toHaveURL('/accounts');
    await page.goBack();
    await expectNothingOpenOnHome(page);

    await page.goBack();
    await home(page).arrived();
    await page.goBack({waitUntil: 'commit'});
    await expect(page).toHaveURL('/trends');
  });

  test('a reload after closing the import shows Home alone', async ({page, bankData}) => {
    await bankData(ONE_TRANSACTION);
    await page.goto('/import');
    await closeImport(page);

    await withImportOn(page, () => page.reload());
    await expectNothingOpenOnHome(page);
  });

  test('logged out, asks to log in, then opens a new account at the import in the middle of its empty Home', async ({
    page,
    request,
  }) => {
    const account = await createVerifiedAccount(request);
    await page.goto('/import');
    const login = loginForm(page);
    await login.email.fill(account.email);
    await login.password.fill(account.password);
    await login.submit.click();

    await expect(importStart(page)).toBeVisible();
    const sheet = addDataSheet(page).root;
    const box = await boxOf(sheet);
    expect(box.x).toBeGreaterThan(400);
    expect(1440 - box.x - box.width).toBeGreaterThan(400);
    await sheet.getByRole('button', {name: 'Close'}).click();
    await expect(page).toHaveURL('/');
    await expect(home(page).emptyStateTitle).toBeVisible();
  });

  test('shows Home alone when importing is switched off', async ({
    page,
    freshAccount: _account,
  }) => {
    await mockFileImportOff(page, API_URL);
    const importList = page.waitForResponse(`${API_URL}/bank-imports`);
    await page.goto('/import');
    await importList;
    await expect(home(page).emptyStateTitle).toBeVisible();
    await expectNothingOpenOnHome(page);
  });
});
