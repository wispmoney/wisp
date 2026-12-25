import type {Page} from '@playwright/test';
import {
  BANK_LIST,
  type BankConnectionAspsp,
  type CreateBankRequest,
  OTHER_BANK_EXPORT_TEXT,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataPage,
  expect,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, mockApi} from '../../utils/api-mocks';
import {CHECKING, importSummary, mockFileImport, sentForm} from '../../utils/file-import';
import {animationsSettled, boxOf} from '../../utils/layout';
import {
  UNKNOWN_TABLE,
  camt053,
  daysAgo,
  reportMapperOn,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const RABOBANK = BANK_LIST.find((bank) => bank.id === 'rabobank')!;
const BOURSOBANK = BANK_LIST.find((bank) => bank.id === 'boursobank')!;
const DUTCH = BANK_LIST.filter((bank) => bank.country === 'NL');
const FRENCH = BANK_LIST.filter((bank) => bank.country === 'FR');
const SEVERAL_COUNTRIES = BANK_LIST.filter((bank) => bank.country === null);
const UNTESTED =
  "No file from this bank has been read yet. If one can't be read straight away, you'll be asked to check its columns once.";
const LOGO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==';

const PICKER = 'Which bank is the file from?';

async function openPicker(page: Page) {
  await page.goto('/accounts');
  await sidebar(page).addData.click();
  const sheet = addDataPage(page).root;
  await sheet.getByRole('button', {name: /^Import statements/}).click();
  await expect(sheet.getByRole('heading', {name: 'Which bank is the file from?'})).toBeVisible();
  await animationsSettled(sheet);
  return sheet;
}

test.describe('the bank picker in Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam', locale: 'en-NL'});

  test("lists the likely country's banks, then the banks of several countries, then Another bank", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
      {name: 'RABOBANK', country: 'NL', logoUrl: LOGO},
      {name: 'Revolut', country: 'LT', logoUrl: LOGO},
      {name: 'Knab', country: 'DE', logoUrl: LOGO},
    ]);
    const sheet = await openPicker(page);

    const search = sheet.getByRole('searchbox', {name: 'Search banks in every country'});
    await expect(search).not.toBeFocused();

    const country = sheet.getByRole('button', {name: /Change$/});
    await expect(country).toContainText('Netherlands');
    const rows = sheet.getByRole('list').getByRole('button');
    await expect(rows).toHaveCount(DUTCH.length + SEVERAL_COUNTRIES.length + 1);
    for (const [index, bank] of [...DUTCH, ...SEVERAL_COUNTRIES].entries())
      await expect(rows.nth(index)).toContainText(bank.name);
    await expect(rows.nth(DUTCH.length)).toContainText('Several countries');
    await expect(rows.last()).toHaveText(/^Another bank/);
    expect((await boxOf(rows.first())).height).toBeGreaterThanOrEqual(56);
    const logo = (name: string) =>
      sheet.getByRole('button', {name}).getByTestId('bank-wordmark').locator('img');
    await expect(logo(RABOBANK.name)).toHaveAttribute('src', LOGO);
    await expect(logo('Revolut')).toHaveAttribute('src', LOGO);
    await expect(logo('Knab')).toHaveCount(0);
    await expect(logo('Another bank')).toHaveCount(0);
  });

  test("lists another country's banks, finds banks in every country, and keeps the country when an untested bank is changed", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const sheet = await openPicker(page);
    const search = sheet.getByRole('searchbox', {name: 'Search banks in every country'});
    const country = sheet.getByRole('button', {name: /Change$/});
    const rows = sheet.getByRole('list').getByRole('button');

    await country.click();
    await expect(sheet.getByRole('heading', {name: 'Choose a country'})).toBeVisible();
    await sheet.getByRole('button', {name: /^France/}).click();
    await expect(country).toContainText('France');
    await expect(rows).toHaveCount(FRENCH.length + SEVERAL_COUNTRIES.length + 1);
    await expect(rows.first()).toContainText(FRENCH[0].name);

    await search.fill('sparkasse');
    await expect(rows).toHaveText([/^Sparkasse\s*Germany$/, /^Another bank/]);
    await search.fill('bourso');

    await sheet.getByRole('button', {name: BOURSOBANK.name}).click();
    await expect(sheet.getByRole('heading', {name: 'Import a file'})).toBeVisible();
    const steps = sheet.getByRole('list', {name: `How to get the file from ${BOURSOBANK.name}`});
    await expect(steps.getByRole('listitem')).toHaveText([...BOURSOBANK.exportSteps.steps]);
    await expect(sheet.getByText(UNTESTED)).toBeVisible();

    await sheet.getByRole('button', {name: 'Change bank'}).click();
    await expect(sheet.getByRole('heading', {name: 'Which bank is the file from?'})).toBeVisible();
    await expect(country).toContainText('France');
  });

  test('after a change of bank for another file of an import, a reload and Back keep the bank picked last', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockFileImport(page, {
      imports: [
        importSummary({
          bankId: RABOBANK.id,
          filesCount: 1,
          statementGaps: [
            {
              bankAccountId: CHECKING.id,
              from: '2026-06-01',
              to: '2026-06-30',
              amount: '-12.50',
              currency: 'EUR',
            },
          ],
        }),
      ],
    });
    await page.goto('/add-data?step=history');
    const sheet = addDataPage(page).root;
    const search = sheet.getByRole('searchbox', {name: 'Search banks in every country'});
    const steps = (name: string) =>
      sheet.getByRole('list', {name: `How to get the file from ${name}`});
    await sheet.getByRole('button', {name: /212 new/}).click();
    await sheet.getByRole('button', {name: 'Import a statement'}).click();
    await expect(steps(RABOBANK.name)).toBeVisible();
    await sheet.getByRole('button', {name: 'Change bank'}).click();
    await search.fill('bourso');
    await sheet.getByRole('button', {name: BOURSOBANK.name}).click();
    await expect(steps(BOURSOBANK.name)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`bank=${BOURSOBANK.id}`));
    await page.reload();
    await expect(steps(BOURSOBANK.name)).toBeVisible();
    await page.goBack();
    await expect(sheet.getByRole('heading', {name: PICKER})).toBeVisible();
    await page.goForward();
    await expect(steps(BOURSOBANK.name)).toBeVisible();
  });

  test("shows a tested bank's export steps and imports its file with the bank's id", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const sheet = await openPicker(page);
    const search = sheet.getByRole('searchbox', {name: 'Search banks in every country'});
    await search.fill('bourso');
    await sheet.getByRole('button', {name: BOURSOBANK.name}).click();
    await sheet.getByRole('button', {name: 'Change bank'}).click();
    await search.fill('rabo');
    await sheet.getByRole('button', {name: RABOBANK.name}).click();
    await expect(
      sheet
        .getByRole('list', {name: `How to get the file from ${RABOBANK.name}`})
        .getByRole('listitem'),
    ).toHaveText([...RABOBANK.exportSteps.steps]);
    await expect(sheet.getByText(UNTESTED)).toHaveCount(0);

    const files = statementImport(page);
    await files.fileInput.setInputFiles([statementFile('statement.pdf', '%PDF-1.4\n%Example\n')]);
    await expect(files.alert.getByText("PDF statements can't be read yet")).toBeVisible();
    await expect(sheet.getByRole('button', {name: 'Tell us your bank'})).toHaveCount(0);

    const sent = await watchImportPosts(page);
    await files.fileInput.setInputFiles([
      statementFile(
        'rabobank.xml',
        camt053({entries: [{amount: '-12.50', day: daysAgo(3), info: 'Example Shop'}]}),
      ),
    ]);
    await expect(files.checkHeading).toBeVisible();
    await files.confirm();
    await expect(sheet.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    const form = {files: ['rabobank.xml'], fields: {bankId: RABOBANK.id}};
    expect(sent.previews.map(sentForm)).toEqual([form]);
    expect(sent.uploads.map(sentForm)).toEqual([form]);
  });

  test('a file whose columns cannot be worked out leads to Tell us your bank, which sends no file', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await reportMapperOn(page);
    const proposals: string[] = [];
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports/layout-proposals`)
        proposals.push(sentForm(request).fields.bankId);
    });
    await errorReply(page, `${API_URL}/bank-imports/layout-proposals`, {
      status: 422,
      body: {statusCode: 422, message: 'Refused.', code: 'layout_not_mappable', file: 1},
    });
    const requests: {contentType: string | null; body: unknown}[] = [];
    page.on('request', async (request) => {
      if (request.url() !== `${API_URL}/bank-imports/bank-requests`) return;
      requests.push({
        contentType: await request.headerValue('content-type'),
        body: request.postDataJSON(),
      });
    });
    const release = await holdRequests(page, `${API_URL}/bank-imports/bank-requests`);
    await errorReply(page, `${API_URL}/bank-imports/bank-requests`, {
      times: 1,
      body: {statusCode: 500, message: 'Server error'},
    });
    const sheet = await openPicker(page);

    await sheet.getByRole('button', {name: /^Another bank/}).click();
    await expect(sheet.getByText(OTHER_BANK_EXPORT_TEXT)).toBeVisible();
    const preview = page.waitForRequest(`${API_URL}/bank-imports/preview`);
    await statementImport(page).fileInput.setInputFiles([
      statementFile('export.csv', UNKNOWN_TABLE),
    ]);
    await sheet.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(sheet.getByRole('alert')).toContainText("Couldn't work out this file's columns");
    expect(sentForm(await preview).fields).toEqual({bankId: 'other'});
    expect(proposals).toEqual(['other']);

    await sheet.getByRole('button', {name: 'Tell us your bank'}).click();
    await expect(sheet.getByRole('heading', {name: 'Tell us your bank'})).toBeVisible();
    await expect(
      sheet.getByText("Your file isn't sent, and we don't reply to these."),
    ).toBeVisible();
    const send = sheet.getByRole('button', {name: 'Send'});
    await expect(send).toBeDisabled();

    await sheet.getByLabel('Bank name').fill('Example Regional Bank');
    await sheet.getByRole('combobox', {name: 'Country'}).press('Enter');
    await page
      .getByRole('dialog', {name: 'Country', exact: true})
      .getByRole('radio', {name: 'Netherlands'})
      .press('Enter');
    const fileTypes = sheet.getByRole('group', {name: 'Files it lets you download'});
    await fileTypes.getByRole('button', {name: 'Excel'}).click();
    await fileTypes.getByRole('button', {name: 'CSV'}).click();
    await expect(fileTypes.getByRole('button', {name: 'CSV'})).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await send.click();
    await expect(sheet.getByRole('alert')).toContainText("Couldn't send this");
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(sheet.getByLabel('Bank name')).toHaveValue('Example Regional Bank');

    await send.click();
    try {
      await expect(sheet.getByRole('button', {name: 'Sending…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(sheet.getByRole('status')).toContainText(
      "Thanks. We read every request, but we don't reply.",
    );
    const sent = {
      contentType: 'application/json',
      body: {
        bankName: 'Example Regional Bank',
        country: 'NL',
        fileTypes: ['csv', 'excel'],
      } satisfies CreateBankRequest,
    };
    expect(requests).toEqual([sent, sent]);

    await sheet.getByRole('button', {name: 'Done'}).click();
    await expect(sheet).toBeHidden();
  });
});

test.describe('the bank picker for a browser whose region it does not list', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'America/New_York', locale: 'en-US'});

  test("opens at the country of the account's time zone", async ({
    page,
    freshAccount: _account,
  }) => {
    const zoned = await page.request.patch(`${API_URL}/accounts/me`, {
      data: {timeZone: 'Europe/Amsterdam'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(zoned.ok()).toBe(true);
    const sheet = await openPicker(page);

    await expect(sheet.getByRole('button', {name: /Change$/})).toContainText('Netherlands');
    await expect(sheet.getByRole('list').getByRole('button').first()).toContainText(DUTCH[0].name);
  });
});
