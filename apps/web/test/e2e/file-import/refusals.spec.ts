import type {BankImportError} from '@wisp/contracts';

import {API_URL, expect, statementImport, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {UNKNOWN_TABLE, camt053, statementFile} from '../../utils/statement-files';
import {countAfterToasts} from '../../utils/toasts';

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
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('a refusal names the refused file, says nothing was imported and lets other files be chosen', async ({
    page,
    freshAccount: _account,
  }) => {
    let previews = 0;
    let uploads = 0;
    await page.route(`${API_URL}/bank-imports/preview`, (route) => {
      previews++;
      return route.fallback();
    });
    await page.route(`${API_URL}/bank-imports`, (route) => {
      if (route.request().method() === 'POST') uploads++;
      return route.fallback();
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

  for (const {name, file, content, title, description} of [
    {
      name: 'an old Excel file',
      file: 'statement.xls',
      content: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]),
      title: "Old Excel files aren't supported",
      description: 'Download the statement as CAMT.053, MT940, CSV or Excel (.xlsx) instead.',
    },
    {
      name: 'a PDF statement',
      file: 'statement.pdf',
      content: '%PDF-1.4\n%Example statement\n',
      title: "PDF statements can't be read yet",
      description:
        'Download the statement from your bank as CSV, CAMT.053, MT940, OFX or Excel (.xlsx) instead.',
    },
  ]) {
    test(`${name} is refused with the formats to download instead`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/accounts');
      const files = statementImport(page);
      await files.open();
      await files.fileInput.setInputFiles([statementFile(file, content)]);

      await expect(files.alert.getByText(title)).toBeVisible();
      await expect(files.alert).toContainText(`${description} Nothing was imported.`);
      expect(await countAfterToasts(page, page.getByText(title))).toBe(1);
    });
  }

  test("lists the supported files, and a file laid out like a bank's export that doesn't read as one names the bank", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.route(`${API_URL}/bank-imports/preview`, (route) =>
      fulfillJson(
        route,
        {
          statusCode: 422,
          message: 'Refused.',
          code: 'layout_not_recognized',
          file: 1,
          layout: 'rabobank-nl',
        } satisfies BankImportError,
        422,
      ),
    );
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

    await files.fileInput.setInputFiles([statementFile('transactions.csv', UNKNOWN_TABLE)]);

    await expect(
      files.alert.getByText("This file doesn't look the way Rabobank's exports usually do"),
    ).toBeVisible();
    await expect(files.alert).toHaveText(
      /Wisp didn't import anything from it\. Try exporting it again, or use CAMT\.053 or MT940 if your bank offers them\.$/,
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

    await expect(files.alert.getByText("Wisp doesn't know this file's layout yet")).toBeVisible();
    await expect(files.alert).toContainText(
      'Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.',
    );
    await expect(files.sheet.getByRole('button', {name: 'Work out the columns'})).toHaveCount(0);
    await expect(files.sheet.getByRole('button', {name: 'Supported files'})).toBeVisible();
    await expect(files.sheet.getByRole('list', {name: 'Chosen files'})).toHaveCount(0);
  });
});
