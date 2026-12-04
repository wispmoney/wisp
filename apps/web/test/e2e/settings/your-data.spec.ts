import type {Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';

import {HOME_REVIEW_COUNTS} from '../../data/home-history.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {mockJson} from '../../utils/api-mocks';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '12.40', day: '2026-10-05'},
  {name: 'Example Garage', amount: '30.00', day: '2026-10-06'},
  {name: 'Example Bakery', amount: '8.10', day: '2026-10-08'},
];

/** A one-statement camt.053 file with the payments above. */
function statement() {
  const entries = PAYMENTS.map(
    ({name, amount, day}, index) =>
      `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<AcctSvcrRef>EXAMPLE${index}</AcctSvcrRef>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${name}</AddtlNtryInf></Ntry>`,
  ).join('');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>` +
      `<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-10-31T00:00:00</CreDtTm></GrpHdr>` +
      `<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>` +
      `<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>${entries}</Stmt>` +
      `</BkToCstmrStmt></Document>`,
  );
}

async function importPayments(page: Page) {
  const response = await page.request.post(`${API_URL}/bank-imports`, {
    multipart: {files: {name: 'statement.xml', mimeType: 'application/xml', buffer: statement()}},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
}

const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe('Your data', () => {
  test('Export this view downloads a CSV of the rows the filtered list shows, at phone and desktop widths', async ({
    page,
    freshAccount: _account,
  }) => {
    await importPayments(page);
    for (const viewport of [
      {width: 393, height: 852},
      {width: 1440, height: 900},
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/transactions?search=Bakery');
      const rows = page.getByRole('button', {name: /^Example Bakery /});
      await expect(rows).toHaveCount(2);
      await expect(page.getByRole('button', {name: /^Example Garage /})).toHaveCount(0);
      expect(await pageScrollsSideways(page)).toBe(false);

      const download = page.waitForEvent('download');
      await page.getByRole('button', {name: 'Export this view'}).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/^wisp-transactions-\d{4}-\d{2}-\d{2}\.csv$/);
      const lines = (await readFile(await file.path(), 'utf8')).trim().split(/\r\n/);
      expect(lines[0]).toBe(
        'Booking date,Value date,Transaction date,Account,Account IBAN,Currency,Amount,Status,Counterparty,Counterparty IBAN,Description,Category,Note,Tags',
      );
      expect(
        lines.slice(1).map((line) => line.split(',').slice(0, 1).concat(line.split(',')[6])),
      ).toEqual([
        ['2026-10-05', '-12.40'],
        ['2026-10-08', '-8.10'],
      ]);
      expect(lines.slice(1).every((line) => line.includes('"Example Bakery"'))).toBe(true);
    }
  });

  test('Export all data asks for the password, prepares the file and downloads it', async ({
    page,
    freshAccount: {password},
  }) => {
    await importPayments(page);
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/settings/data');

    await page.getByRole('button', {name: /^Export all data/}).click();
    const dialog = page.getByRole('dialog', {name: 'Export all data'});
    await dialog.getByLabel('Enter your password to confirm').fill('example-wrong-password');
    await dialog.getByRole('button', {name: 'Export'}).click();
    await expect(dialog.getByText('Invalid password.')).toBeVisible();

    await dialog.getByLabel('Enter your password to confirm').fill(password);
    await dialog.getByRole('button', {name: 'Export'}).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Your file is ready')).toBeVisible({timeout: 15_000});
    expect(await pageScrollsSideways(page)).toBe(false);

    const download = page.waitForEvent('download');
    await page.getByRole('button', {name: 'Download'}).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^wisp-data-\d{4}-\d{2}-\d{2}\.zip$/);
    // A zip archive starts with a local file header.
    expect((await readFile(await file.path())).subarray(0, 4).toString('hex')).toBe('504b0304');
  });

  test('turning AI categorization off asks first in place, and the choice stays after a reload', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    await mockJson(page, '**/bank-transactions/review-counts', {
      ...HOME_REVIEW_COUNTS,
      waiting: 2000,
      waitingUntil: '2026-12-05',
      waitingLast: '2027-01-13',
    });
    await page.goto('/settings/categories');
    const aiSwitch = page.getByRole('switch', {name: /Categorize with AI/});
    await expect(aiSwitch).toBeChecked();
    const allowance = page.getByTestId('ai-allowance');
    await expect(allowance).toContainText('AI allowance');
    await expect(allowance).toContainText('20,000 of 20,000 left. 100 more each day.');
    const left = allowance.getByRole('progressbar', {name: 'AI allowance left'});
    await expect(left).toHaveAttribute('aria-valuenow', '20000');
    await expect(left).toHaveAttribute('aria-valuemax', '20000');
    await allowance.getByRole('link', {name: '2,000 waiting'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
    await expect(page.getByRole('tab', {name: 'Waiting'})).toHaveAttribute('aria-selected', 'true');
    await page.goBack();

    await aiSwitch.click();
    const confirm = page.getByRole('group', {name: 'Turn off AI categorization'});
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', {name: 'Cancel'}).click();
    await expect(confirm).toBeHidden();
    await expect(aiSwitch).toBeChecked();

    await aiSwitch.click();
    await confirm.getByRole('button', {name: 'Turn off'}).click();
    await expect(confirm).toBeHidden();
    await expect(aiSwitch).not.toBeChecked();
    await expect(page.getByText(/^Off\. New transactions go to To check/)).toBeVisible();
    await expect(allowance).toBeHidden();
    expect(await pageScrollsSideways(page)).toBe(false);

    await page.reload();
    await expect(page.getByRole('switch', {name: /Categorize with AI/})).not.toBeChecked();
    await page.getByRole('switch', {name: /Categorize with AI/}).click();
    await expect(page.getByRole('switch', {name: /Categorize with AI/})).toBeChecked();
  });
});
