import type {Page} from '@playwright/test';

import {accountsPage, addDataSheet, expect, sidebar, statementImport, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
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

async function openWithImportOn(page: Page, path: string) {
  const importList = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/bank-imports' && response.ok(),
  );
  await page.goto(path);
  await importList;
}

test.describe('Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

  test('a statement dropped on Transactions while the sheet loads imports in the Add data sheet, which stays on Transactions', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openWithImportOn(page, '/transactions');
    await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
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
    await expect(page).toHaveURL(/\/transactions$/);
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
    await openWithImportOn(page, '/insights');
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
