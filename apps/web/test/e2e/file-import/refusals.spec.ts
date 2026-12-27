import {BANK_LIST, type CreateBankRequest} from '@wisp/contracts';

import {API_URL, addDataPage, expect, statementImport, test} from '../../fixtures';
import {holdRequests, loseReplies} from '../../utils/api-mocks';
import {boxOf, layoutShifts} from '../../utils/layout';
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
const MAY = camt053({
  opening: '87.50',
  closing: '80.00',
  entries: [{amount: '-7.50', day: '2026-05-02', info: 'Example Shop'}],
});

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
    await expect(files.alert).toContainText('statement-march.xml');
    await expect(files.alert).toContainText(
      'It may be incomplete or protected with a password. Download it again from your bank. Neither file was imported. You can import the other one without it.',
    );
    await expect(files.alert).toBeInViewport({ratio: 1});
    await expect(files.alert).toBeFocused();
    const chooser = page.waitForEvent('filechooser');
    await files.alert.getByRole('button', {name: 'Choose another file'}).click();
    await chooser;
    await files.fileInput.setInputFiles([APRIL]);
    await files.confirm();
    await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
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
    const {back, bankSearch} = addDataPage(page);
    const tellUs = files.sheet.getByRole('button', {name: 'Tell us your bank'});
    const chooseFile = async () => {
      await files.fileInput.setInputFiles([
        statementFile('statement.xls', OFFICE_FILE_WITHOUT_WORKBOOK),
      ]);
      await expect(files.alert.getByText(title)).toBeVisible();
    };
    const changeBankTo = async (name: string) => {
      await back.click();
      await bankSearch.fill(name);
      await files.sheet.getByRole('option', {name}).click();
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
    await files.sheet.getByRole('checkbox', {name: 'Excel'}).click();
    await files.sheet.getByRole('button', {name: 'Send'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Sent'})).toBeFocused();
    expect((await sent).postDataJSON()).toEqual({
      bankName: 'Example Old Excel Bank',
      country: 'NL',
      fileTypes: ['excel'],
    } satisfies CreateBankRequest);
    await files.sheet.getByRole('button', {name: 'Done'}).click();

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
    await files.sheet.getByRole('checkbox', {name: 'PDF only'}).click();
    await files.sheet.getByRole('button', {name: 'Send'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Sent'})).toBeFocused();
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

    const canRead = files.sheet.getByRole('button', {name: 'Which files can Wisp read?'});
    await canRead.click();
    await expect(canRead).toHaveAttribute('aria-expanded', 'true');
    await expect(
      files.sheet.getByText(
        'CAMT.053, MT940, OFX and QFX, and CSV or Excel files from most banks.',
      ),
    ).toBeVisible();
    await expect(
      files.sheet.getByText(
        "Several files or a zip at once work too. PDF statements can't be read yet.",
      ),
    ).toBeVisible();

    await files.fileInput.setInputFiles([
      statementFile('transactions.csv', rabobankExport('2026-02-31')),
    ]);

    await expect(
      files.alert.getByText("This file doesn't look the way Rabobank's exports usually do"),
    ).toBeVisible();
    await expect(files.alert).toContainText(
      'Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. Nothing was imported.',
    );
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
    await expect(
      files.sheet.getByRole('button', {name: 'Which files can Wisp read?'}),
    ).toBeVisible();
  });

  test('an empty file, a period without transactions and a photo each say what to do next, and the photo opens the list of files Wisp can read', async ({
    page,
    freshAccount: _account,
  }) => {
    let previews = 0;
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports/preview`) previews++;
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([APRIL, statementFile('empty.csv', '')]);
    await expect(files.alert.getByText('This file is empty')).toBeVisible();
    await expect(files.alert).toContainText('empty.csv');
    await expect(files.alert).toContainText(
      "There's nothing in it to read. Download it again from your bank. Neither file was imported.",
    );
    expect(previews).toBe(0);

    await files.fileInput.setInputFiles([statementFile('quiet-month.xml', camt053({entries: []}))]);
    await expect(files.alert.getByText('No transactions in this file')).toBeVisible();
    await expect(files.alert).toContainText(
      'Download a period with transactions from your bank. Nothing was imported.',
    );

    await files.fileInput.setInputFiles([statementFile('holiday-photo.jpg', 'not a statement')]);
    await expect(files.alert.getByText("Can't read this file")).toBeVisible();
    await expect(
      files.sheet.getByRole('button', {name: 'Which files can Wisp read?'}),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(files.sheet.getByText('CAMT.053, MT940, OFX and QFX')).toBeVisible();
    await expect(files.alert.getByRole('button', {name: 'Tell us your bank'})).toBeVisible();
  });

  for (const width of [390, 1440])
    test(`at ${width}px, files whose reading failed are read again, or others instead, where the failure stands, which keeps its size and the focus`, async ({
      page,
      freshAccount: _account,
    }) => {
      const PREVIEW = `${API_URL}/bank-imports/preview`;
      await page.setViewportSize({width, height: 844});
      await loseReplies(page, PREVIEW, {arrives: false, times: 1});
      await page.goto('/add-data?step=file');
      const files = statementImport(page);
      await files.fileInput.setInputFiles([APRIL]);
      await expect(files.alert.getByText("Couldn't import this file")).toBeVisible();
      const supported = files.sheet.getByRole('button', {name: 'Which files can Wisp read?'});
      const place = async () => [await boxOf(files.alert), await boxOf(supported)];
      const before = await place();

      const readAgain = await holdRequests(page, PREVIEW, {
        times: 1,
        then: (route) => route.abort('internetdisconnected'),
      });
      const again = files.alert.getByRole('button', {name: 'Try again'});
      const other = files.alert.getByRole('button', {name: 'Choose another file'});
      try {
        await again.focus();
        await again.press('Enter');
        await expect(files.alert.getByRole('button', {name: 'Reading your file'})).toBeFocused();
        await expect(other).toHaveAttribute('aria-disabled', 'true');
        expect(layoutShifts(before, await place())).toEqual([]);
        await files.dropUnreadableFolder(files.alert);
      } finally {
        readAgain();
      }
      await expect(again).toBeFocused();
      await expect(files.alert.getByText("Couldn't import this file")).toBeVisible();
      expect(layoutShifts(before, await place())).toEqual([]);

      const readOthers = await holdRequests(page, PREVIEW, {times: 1});
      try {
        await other.focus();
        await files.fileInput.setInputFiles([APRIL, statementFile('statement-may.xml', MAY)]);
        await expect(files.alert.getByRole('button', {name: 'Reading your files'})).toBeFocused();
        await expect(files.alert.getByText("Couldn't import this file")).toBeHidden();
        expect(layoutShifts(before, await place())).toEqual([]);
        await files.sheet.getByRole('button', {name: 'Chosen files 2'}).click();
        await expect(files.chosenFiles).toHaveText([/statement-april\.xml/, /statement-may\.xml/]);
      } finally {
        readOthers();
      }
      await expect(files.checkHeading).toBeVisible();
    });
});
