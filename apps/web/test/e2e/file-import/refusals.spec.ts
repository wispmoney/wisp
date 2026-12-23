import {BANK_LIST, type CreateBankRequest} from '@wisp/contracts';

import {API_URL, expect, statementImport, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';
import {
  OFFICE_FILE_WITHOUT_WORKBOOK,
  UNKNOWN_TABLE,
  camt053,
  rabobankExport,
  statementFile,
} from '../../utils/statement-files';
import {countAfterToasts} from '../../utils/toasts';

const VERIFIED = BANK_LIST.find((bank) => bank.id === 'rabobank')!;
const UNVERIFIED = BANK_LIST.find((bank) => bank.id === 'boursobank')!;
const APRIL = statementFile(
  'statement-april.xml',
  camt053({
    opening: '100.00',
    closing: '87.50',
    entries: [{amount: '-12.50', day: '2026-04-02', info: 'Example Shop'}],
  }),
);

test.describe('files an import refuses', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam', locale: 'en-NL'});

  test('a refusal names the refused file, says nothing was imported and lets other files be chosen', async ({
    page,
    freshAccount: _account,
  }) => {
    let previews = 0;
    let uploads = 0;
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports/preview`) previews++;
      if (request.url() === `${API_URL}/bank-imports` && request.method() === 'POST') uploads++;
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      APRIL,
      statementFile(
        'statement-march.xml',
        camt053({
          opening: '100.00',
          closing: '50.00',
          entries: [{amount: '-10.00', day: '2026-03-02', info: 'Example Cafe'}],
        }),
      ),
    ]);

    await expect(files.alert.getByText("This file couldn't be read")).toBeVisible();
    await expect(files.alert).toContainText(
      "statement-march.xml: Something in it doesn't add up. Download it again from your bank and retry. Nothing was imported.",
    );
    const supportedFiles = files.sheet.getByRole('button', {name: 'Supported files'});
    const supportedBox = await boxOf(supportedFiles);
    expect((await boxOf(files.alert)).y).toBeGreaterThanOrEqual(
      supportedBox.y + supportedBox.height,
    );
    await expect(files.sheet.getByRole('list', {name: 'Chosen files'})).toHaveCount(0);
    await files.fileInput.setInputFiles([APRIL]);
    await files.confirm();
    await expect(files.sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(previews).toBe(2);
    expect(uploads).toBe(1);
  });

  test('an Office file that holds no workbook is refused with the formats to download instead, and its bank can be named unless it is verified', async ({
    page,
    freshAccount: _account,
  }) => {
    const title = "Can't open this file";
    await page.goto('/accounts');
    const files = statementImport(page);
    const tellUs = files.sheet.getByRole('button', {name: 'Tell us your bank'});
    const chooseFile = async () => {
      await files.fileInput.setInputFiles([
        statementFile('statement.xls', OFFICE_FILE_WITHOUT_WORKBOOK),
      ]);
      await expect(files.alert.getByText(title)).toBeVisible();
    };
    const changeBankTo = async (name: string) => {
      await files.sheet.getByRole('button', {name: 'Change bank'}).click();
      await files.sheet.getByRole('searchbox', {name: 'Search banks in every country'}).fill(name);
      await files.sheet.getByRole('button', {name}).click();
      await expect(files.alert).toHaveCount(0);
    };

    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await files.drop(page.getByRole('main'), [
      {name: 'statement.xls', content: [...OFFICE_FILE_WITHOUT_WORKBOOK]},
    ]);
    await expect(files.alert.getByText(title)).toBeVisible();
    await expect(files.alert).toContainText(
      "It is protected with a password, was made with a very old version of Excel or isn't an Excel file. Download the statement as CAMT.053, MT940, CSV or an Excel .xlsx file instead. Nothing was imported.",
    );
    expect(await countAfterToasts(page, page.getByText(title))).toBe(1);

    const sent = page.waitForRequest(`${API_URL}/bank-imports/bank-requests`);
    await tellUs.click();
    await files.sheet.getByLabel('Bank name').fill('Example Old Excel Bank');
    await files.sheet.getByRole('button', {name: 'Excel'}).click();
    await files.sheet.getByRole('button', {name: 'Send'}).click();
    await expect(files.sheet.getByRole('status')).toContainText('We read every request');
    expect((await sent).postDataJSON()).toEqual({
      bankName: 'Example Old Excel Bank',
      country: 'NL',
      fileTypes: ['excel'],
    } satisfies CreateBankRequest);
    await files.done.click();

    await files.open();
    await chooseFile();
    await expect(tellUs).toBeVisible();

    await changeBankTo(UNVERIFIED.name);
    await chooseFile();
    await expect(tellUs).toBeVisible();

    await changeBankTo(VERIFIED.name);
    await chooseFile();
    await expect(tellUs).toHaveCount(0);
  });

  test('a PDF statement is refused with the formats to download instead, and a bank with nothing else can be named', async ({
    page,
    freshAccount: _account,
  }) => {
    const title = "PDF statements can't be read yet";
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile('statement.pdf', '%PDF-1.4\n%Example statement\n'),
    ]);

    await expect(files.alert.getByText(title)).toBeVisible();
    await expect(files.alert).toContainText(
      'Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead. Nothing was imported.',
    );
    expect(await countAfterToasts(page, page.getByText(title))).toBe(1);

    const sent = page.waitForRequest(`${API_URL}/bank-imports/bank-requests`);
    await files.sheet.getByRole('button', {name: 'Tell us your bank'}).click();
    await files.sheet.getByLabel('Bank name').fill('Example Paper Bank');
    await files.sheet.getByRole('button', {name: 'PDF only'}).click();
    await files.sheet.getByRole('button', {name: 'Send'}).click();
    await expect(files.sheet.getByRole('status')).toContainText('We read every request');
    expect((await sent).postDataJSON()).toEqual({
      bankName: 'Example Paper Bank',
      country: 'NL',
      fileTypes: ['pdf'],
    } satisfies CreateBankRequest);
  });

  test("lists the supported files, and a file laid out like a bank's export that doesn't read as one names the bank", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();

    const supportedFiles = files.sheet.getByRole('button', {name: 'Supported files'});
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const opened = [...document.querySelectorAll('[role="dialog"]')].some((dialog) =>
          dialog.textContent?.includes('CAMT.053, MT940, OFX and QFX'),
        );
        if (!opened) return;
        observer.disconnect();
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}),
        );
        document.body.dataset.earlyEscape = 'sent';
      });
      observer.observe(document.body, {childList: true, subtree: true});
    });
    await supportedFiles.click();
    await expect(page.locator('body')).toHaveAttribute('data-early-escape', 'sent');
    const supported = page.getByRole('dialog', {name: 'Supported files'});
    await expect(supported).toBeHidden();
    await expect(files.sheet.getByRole('heading', {name: 'Import a file'})).toBeVisible();
    await expect(supportedFiles).toBeFocused();

    await supportedFiles.click();
    await expect(supported.getByText('CAMT.053, MT940, OFX and QFX')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(supported).toBeHidden();
    await expect(files.sheet.getByRole('heading', {name: 'Import a file'})).toBeVisible();
    await expect(supportedFiles).toBeFocused();

    await files.fileInput.setInputFiles([
      statementFile('transactions.csv', rabobankExport('2026-02-31')),
    ]);

    await expect(
      files.alert.getByText("This file doesn't look the way Rabobank's exports usually do"),
    ).toBeVisible();
    await expect(files.alert).toHaveText(
      /Try exporting it again, or use CAMT\.053 or MT940 if your bank offers them\. Nothing was imported\.$/,
    );
    await expect(files.sheet.getByRole('button', {name: 'Choose files'})).toBeVisible();
  });

  test('a file in no layout Wisp knows says so while working out columns is off, and offers nothing more', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([statementFile('transactions.csv', UNKNOWN_TABLE)]);

    await expect(files.alert.getByText("This file's layout isn't known yet")).toBeVisible();
    await expect(files.alert).toContainText(
      'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.',
    );
    await expect(files.sheet.getByRole('button', {name: 'Work out the columns'})).toHaveCount(0);
    await expect(files.sheet.getByRole('button', {name: 'Supported files'})).toBeVisible();
    await expect(files.sheet.getByRole('list', {name: 'Chosen files'})).toHaveCount(0);
  });
});
