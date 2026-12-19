import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, expect, test} from '../../fixtures';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  refused,
  sentForm,
  statement,
} from '../../utils/file-import';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';

test.describe('which account a statement is, against a mocked API', () => {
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

  test('refuses files too large together before uploading them, with the copy the API would answer', async ({
    page,
  }) => {
    const api = await mockFileImport(page, {uploads: [created(importSummary({filesCount: 1}))]});
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles(
      ['a', 'b', 'c'].map((name) => ({
        ...statement(`statement-${name}.xml`),
        buffer: Buffer.alloc(9 * 1024 * 1024, 0x20),
      })),
    );

    const alert = dialog.getByRole('alert');
    await expect(alert.getByText('These files are too large together')).toBeVisible();
    await expect(alert).toContainText('Import them in smaller batches. Nothing was imported.');
    expect(api.previews).toHaveLength(0);
    expect(api.uploads).toHaveLength(0);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement-a.xml')]);
    await importFound(dialog);
    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(api.uploads).toHaveLength(1);
  });

  test('asks which account a statement is, then sends the same files with the answer', async ({
    page,
  }) => {
    const savings = MOCK_CONNECTION.bankAccounts[1];
    const atExampleBank = {
      name: 'Example Holder',
      details: null,
      currency: 'EUR',
      bankName: 'Example Bank',
      imported: false,
    };
    const logo =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#808080"/></svg>',
      );
    await page.route(`${API_URL}/bank-connections/aspsps`, (route) =>
      fulfillJson(route, [
        {name: MOCK_CONNECTION.aspspName, country: MOCK_CONNECTION.aspspCountry, logoUrl: logo},
      ]),
    );
    const api = await mockFileImport(page, {
      uploads: [
        refused({
          statusCode: 409,
          code: 'target_account_unconfirmed',
          accountQuestions: [
            {
              bank: 'Example Bank',
              currency: 'EUR',
              candidates: [
                {
                  ...atExampleBank,
                  bankAccountId: CHECKING.id,
                  alias: null,
                  cashAccountType: 'CACC',
                  maskedIdentifier: 'NL** **** **** 4300',
                },
                {
                  ...atExampleBank,
                  bankAccountId: savings.id,
                  alias: 'Rainy day',
                  cashAccountType: 'SVGS',
                  maskedIdentifier: 'NL** **** **** 1234',
                },
                {
                  bankAccountId: FILE_ACCOUNT_ID,
                  name: 'Example Bank EUR',
                  details: null,
                  alias: null,
                  cashAccountType: null,
                  maskedIdentifier: null,
                  currency: 'EUR',
                  bankName: 'Imported files',
                  imported: true,
                },
              ],
              newAccount: false,
              layoutPreview: null,
            },
          ],
        }),
        created(importSummary({filesCount: 1})),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.csv')]);

    await expect(dialog.getByRole('heading', {name: 'Which account is this?'})).toBeVisible();
    const question = dialog.getByRole('group', {name: 'Example Bank · EUR'});
    await expect(
      question.getByText("Few of these transactions match what's already in Example Holder."),
    ).toBeVisible();
    const radios = question.getByRole('radio');
    await expect(radios).toHaveCount(3);
    for (const radio of await radios.all()) await expect(radio).not.toBeChecked();
    await expect(radios.nth(0)).toHaveAccessibleName(
      /^Example Holder\s*Current account · ••4300 · Example Bank$/,
    );
    await expect(radios.nth(1)).toHaveAccessibleName(
      /^Rainy day\s*Savings · ••1234 · Example Bank$/,
    );
    await expect(radios.nth(2)).toHaveAccessibleName(/^Example Bank EUR\s*Imported$/);
    const tiles = question.getByTestId('bank-import-account-tile');
    await expect(tiles).toHaveCount(3);
    for (const index of [0, 1])
      await expect(tiles.nth(index).getByTestId('bank-logo').locator('img')).toHaveAttribute(
        'src',
        logo,
      );
    await expect(tiles.nth(2).getByTestId('bank-logo')).toHaveCount(0);
    await expect(tiles.nth(2).locator('svg.lucide-files')).toBeVisible();
    for (const [index, type] of ['wallet', 'piggy-bank', 'landmark'].entries())
      await expect(tiles.nth(index).locator(`svg.lucide-${type}`)).toBeVisible();
    const continueButton = dialog.getByRole('button', {name: 'Continue'});
    await expect(continueButton).toBeDisabled();

    await radios.first().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await expect(question.getByRole('radio', {name: /Rainy day/})).toBeChecked();
    await question.getByText('Example Holder', {exact: true}).click();
    await expect(continueButton).toBeEnabled();
    await continueButton.click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(api.previews).toHaveLength(2);
    expect(api.uploads).toHaveLength(1);
    for (const request of [api.previews[1], api.uploads[0]]) {
      const retry = sentForm(request);
      expect(retry.files).toEqual(['statement.csv']);
      expect(JSON.parse(retry.fields.accountChoices)).toEqual({'Example Bank:EUR': CHECKING.id});
    }
  });

  test("shows a saved layout's rows for a file without a header or account, then sends the answer", async ({
    page,
  }) => {
    const row = {
      date: '2026-03-02',
      amount: '-12.50',
      currency: 'EUR',
      counterparty: null,
      description: 'Example Shop',
      balanceAfter: null,
    };
    const api = await mockFileImport(page, {
      uploads: [
        refused({
          statusCode: 409,
          code: 'target_account_unconfirmed',
          accountQuestions: [
            {
              bank: 'Example Bank',
              currency: 'EUR',
              candidates: [],
              newAccount: true,
              layoutPreview: {
                rowCount: 2,
                dateFrom: '2026-03-02',
                dateTo: '2026-03-03',
                firstRows: [
                  row,
                  {...row, date: '2026-03-03', amount: '2500.00', description: 'Example Employer'},
                ],
                lastRows: [],
                totals: [{currency: 'EUR', moneyIn: '2500.00', moneyOut: '12.50'}],
                accounts: [],
              },
            },
          ],
        }),
        created(importSummary({filesCount: 1})),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.csv')]);

    const question = dialog.getByRole('group', {name: 'Example Bank · EUR'});
    await expect(
      question.getByText(
        'This file has no header and names no account, so it may not be from Example Bank. Check the transactions below look right.',
      ),
    ).toBeVisible();
    const rows = question.getByRole('listitem').filter({hasNotText: / more$/});
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Example Shop');
    await expect(rows.nth(1)).toContainText('Example Employer');
    await expect(question.getByRole('group', {name: 'Totals'})).toContainText('2,500.00');
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 844});
      await animationsSettled(dialog);
      await expect
        .poll(async () => {
          const [box, tile] = await Promise.all([
            rows.last().boundingBox(),
            rows.last().locator('[aria-hidden="true"]').first().boundingBox(),
          ]);
          return box && tile ? [box.height, tile.width, tile.height] : null;
        })
        .toEqual([60, 36, 36]);
      await expectNoHorizontalOverflow(page);
    }
    await question.getByText('A new account').click();
    await dialog.getByRole('button', {name: 'Continue'}).click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    expect(JSON.parse(sentForm(api.uploads[0]).fields.accountChoices)).toEqual({
      'Example Bank:EUR': 'new',
    });
  });

  test('a new account answers the question too, and Cancel goes back to choosing files', async ({
    page,
  }) => {
    const question = {
      statusCode: 409,
      code: 'ambiguous_target_account' as const,
      accountQuestions: [
        {
          bank: 'Example Bank',
          currency: 'EUR',
          candidates: [
            {
              bankAccountId: CHECKING.id,
              name: 'Everyday',
              details: null,
              alias: null,
              cashAccountType: null,
              maskedIdentifier: null,
              currency: 'EUR',
              bankName: 'Example Bank',
              imported: false,
            },
          ],
          newAccount: true,
          layoutPreview: null,
        },
        {
          bank: 'Example Bank',
          currency: 'USD',
          candidates: [],
          newAccount: true,
          layoutPreview: null,
        },
      ],
    };
    const api = await mockFileImport(page, {
      uploads: [refused(question), refused(question), created(importSummary({filesCount: 1}))],
    });
    await page.goto('/accounts');
    let dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.csv')]);
    await expect(dialog.getByText('You have more than one account this could be.')).toHaveCount(2);
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog.getByRole('heading', {name: 'Import a file'})).toBeVisible();

    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.csv')]);
    const eur = dialog.getByRole('group', {name: 'Example Bank · EUR'});
    const tiles = eur.getByTestId('bank-import-account-tile');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(1).locator('svg.lucide-plus')).toBeVisible();
    const [accountTile, newTile] = await Promise.all([boxOf(tiles.nth(0)), boxOf(tiles.nth(1))]);
    expect(newTile.x).toBe(accountTile.x);
    expect(newTile.width).toBe(accountTile.width);
    for (const currency of ['EUR', 'USD'])
      await dialog
        .getByRole('group', {name: `Example Bank · ${currency}`})
        .getByText('A new account')
        .click();
    await dialog.getByRole('button', {name: 'Continue'}).click();
    await importFound(dialog);
    await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
    const retry = sentForm(api.uploads[0]);
    expect(JSON.parse(retry.fields.accountChoices)).toEqual({
      'Example Bank:EUR': 'new',
      'Example Bank:USD': 'new',
    });

    await page.unroute(`${API_URL}/bank-imports`);
    await mockFileImport(page, {
      uploads: [refused({statusCode: 409, code: 'ambiguous_target_account', accountQuestions: []})],
    });
    await dialog.getByRole('button', {name: 'Done'}).click();
    dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.xml')]);
    await expect(dialog.getByRole('alert')).toContainText(
      'This file fits more than one account' +
        'More than one of your accounts has the account number this file names. Nothing was imported.',
    );
  });
});
