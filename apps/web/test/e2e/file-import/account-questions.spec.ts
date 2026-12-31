import type {Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankLogo,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, addDataPage, expect, statementImport, test} from '../../fixtures';
import {holdRequests, mockApi, mockBankConnections} from '../../utils/api-mocks';
import {bankLogoPath, routeMockedBankApp} from '../../utils/bank-connections';
import {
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
import {allOf, animationsSettled, expectNoHorizontalOverflow, gapBetween} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  camt053,
  importStatements,
  nameBank,
  rabobankCardExport,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';
import {setToastsPaused, toasts} from '../../utils/toasts';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const LOGO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#808080"/></svg>',
  );

const CARD_EXPORT = statementFile(
  'card.csv',
  rabobankCardExport(
    ['03', '05', '09', '12', '17', '24'].map((day, index) => ({
      day: `2026-03-${day}`,
      amount: `-${index + 11}.40`,
      info: `Example Shop ${index + 1}`,
    })),
  ),
);

const holder = (account: TestBankAccountInput = {}): TestBankAccountInput => ({
  name: 'Example Holder',
  cashAccountType: 'CACC',
  maskedIdentifier: 'NL** **** **** 4300',
  transactions: [
    {amount: '-80.00', bookingDate: '2026-03-01', description: 'Example Market'},
    {amount: '-90.00', bookingDate: '2026-03-31', description: 'Example Market'},
  ],
  ...account,
});

test.describe('which account a statement is', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('refuses files too large together before uploading them, then imports a smaller choice', async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(30_000);
    const sent = await watchImportPosts(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(
      ['a', 'b', 'c'].map((name) =>
        statementFile(`statement-${name}.xml`, Buffer.alloc(9 * 1024 * 1024, 0x20)),
      ),
    );

    await expect(files.alert.getByText('These files are too large together')).toBeVisible();
    await expect(files.alert).toContainText(
      'Import them in smaller batches. Nothing was imported.',
    );
    expect(sent.previews).toHaveLength(0);
    await files.fileInput.setInputFiles([
      statementFile(
        'statement-a.xml',
        camt053({entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Shop'}]}),
      ),
    ]);
    await files.confirm();
    await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    expect(sent.uploads).toHaveLength(1);
  });

  async function openAccountsToAskAbout(
    page: Page,
    bankData: BankData,
    savingsName: TestBankAccountInput = {alias: 'Rainy day'},
  ) {
    await bankData({
      bankName: 'Example Bank',
      bankCountry: 'NL',
      accounts: [
        {
          ...savingsName,
          cashAccountType: 'SVGS',
          maskedIdentifier: 'NL** **** **** 1234',
        },
      ],
    });
    const [synced] = (
      await bankData({bankName: 'Rabobank', bankCountry: 'NL', accounts: [holder()]})
    ).bankAccounts;
    const imported = await importStatements(page.request, [
      statementFile(
        'other.xml',
        camt053({
          iban: OTHER_IBAN,
          bic: 'COBADEFF',
          entries: [{amount: '-5.00', day: '2026-02-02', info: 'Example Kiosk'}],
        }),
      ),
    ]);
    await nameBank(page.request, imported.accounts[0].id, 'Commerzbank');
    const sent = await watchImportPosts(page);
    await page.goto('/accounts');
    const files = statementImport(page);
    return {
      files,
      sent,
      synced,
      question: files.sheet.getByRole('group', {name: 'Rabobank · EUR'}),
    };
  }

  async function askWhichAccount(...setup: Parameters<typeof openAccountsToAskAbout>) {
    const asked = await openAccountsToAskAbout(...setup);
    const {files} = asked;
    await files.open();
    await files.fileInput.setInputFiles([CARD_EXPORT]);
    await expect(files.sheet.getByRole('heading', {name: 'Which account is this?'})).toBeVisible();
    return asked;
  }

  test('Choose brings the question back, also after Add data was opened for something else', async ({
    page,
    bankData,
  }) => {
    const {files, question} = await openAccountsToAskAbout(page, bankData);
    const release = await holdRequests(page, `${API_URL}/bank-imports/preview`, {method: 'POST'});
    await files.open();
    await files.fileInput.setInputFiles([CARD_EXPORT]);
    try {
      await files.leave();
      await setToastsPaused(page, true);
    } finally {
      release();
    }
    const choose = toasts(page).getByRole('button', {name: 'Choose'});
    await expect(choose).toBeVisible();

    await addDataPage(page).openConnect();
    await files.leave();
    await files.open();
    await files.leave();

    await choose.click();
    await expect(question).toBeVisible();
    await expect(toasts(page)).toBeHidden();

    await question.getByRole('radio').last().check();
    await files.leave();
    await files.reopen();
    await expect(question.getByRole('radio').last()).toBeChecked();
  });

  test('asks which account a statement is when few of its rows match, listing every account with its bank and kind', async ({
    page,
    bankData,
  }) => {
    await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/**', {url: LOGO});
    await mockApi<BankConnectionAspsp[]>(page, `${API_URL}/bank-connections/aspsps`, [
      {name: 'Commerzbank', country: 'DE', logo: {metadataUrl: bankLogoPath('Commerzbank', 'DE')}},
    ]);
    const {files, question} = await askWhichAccount(page, bankData);
    await expect(
      question.getByText("Few of these transactions match what's already in Example Holder."),
    ).toBeVisible();
    const radios = question.getByRole('radio');
    await expect(radios).toHaveCount(4);
    for (const radio of await allOf(radios)) await expect(radio).not.toBeChecked();
    const holderRow = question.getByRole('radio', {name: 'Example Holder', exact: true});
    await expect(holderRow).toHaveAccessibleDescription('Current account · ••4300 · Rabobank');
    const savings = question.getByRole('radio', {name: 'Rainy day'});
    await expect(savings).toHaveAccessibleDescription('Savings · ••1234 · Example Bank');
    const importedRow = radios.filter({hasText: 'Imported'});
    await expect(importedRow).toHaveCount(1);
    await expect(radios.last()).toHaveAccessibleName('A new account');
    for (const row of [holderRow, savings, importedRow])
      await expect(row.locator('img')).toHaveAttribute('src', LOGO);
    const continueButton = files.sheet.getByRole('button', {name: 'Continue'});
    await expect(continueButton).toBeDisabled();
  });

  test('two accounts with one name are told apart in the question, and the line below repeats nothing', async ({
    page,
    bankData,
  }) => {
    const {question} = await askWhichAccount(page, bankData, {name: 'Example Holder'});
    await expect(question.getByRole('radio', {name: /Example Holder/})).toHaveCount(2);
    for (const [name, detail] of [
      ['Rabobank · Example Holder', 'Current account · ••4300'],
      ['Example Bank · Example Holder', 'Savings · ••1234'],
    ])
      await expect(question.getByRole('radio', {name})).toHaveAccessibleDescription(detail);
  });

  test('an answer to which account a statement is sends the same file again with that account', async ({
    page,
    bankData,
  }) => {
    const {files, sent, synced, question} = await askWhichAccount(page, bankData);
    const radios = question.getByRole('radio');
    const continueButton = files.sheet.getByRole('button', {name: 'Continue'});
    await radios.first().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await expect(radios.nth(1)).toBeChecked();
    await question.getByText('Example Holder', {exact: true}).click();
    const release = await holdRequests(page, `${API_URL}/bank-imports/preview`, {method: 'POST'});
    try {
      await continueButton.click();
      await expect(files.sheet.getByRole('button', {name: 'Reading your file…'})).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await expect(question.getByText('Example Holder', {exact: true})).toBeVisible();
    } finally {
      release();
    }
    await files.confirm();

    await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    await expect(files.wentTo).toContainText(['Example Holder']);
    expect(sent.previews).toHaveLength(2);
    expect(sent.uploads).toHaveLength(1);
    for (const request of [sent.previews[1], sent.uploads[0]]) {
      const retry = sentForm(request);
      expect(retry.files).toEqual(['card.csv']);
      expect(JSON.parse(retry.fields.accountChoices)).toEqual({'Rabobank:EUR': synced.id});
    }
  });

  test.describe('with two accounts under one account number', () => {
    test.beforeEach(async ({bankData}) => {
      await bankData({
        bankName: 'Rabobank',
        bankCountry: 'NL',
        accounts: [
          holder({iban: EXAMPLE_IBAN}),
          {name: 'Everyday', iban: EXAMPLE_IBAN, cashAccountType: 'CACC'},
        ],
      });
    });

    test('Back from the account question goes to the file, which can be read again', async ({
      page,
    }) => {
      await page.goto('/accounts');
      const files = statementImport(page);
      await files.open();
      await files.fileInput.setInputFiles([CARD_EXPORT]);
      const asked = files.sheet.getByText(
        "The file doesn't name its account, and it could be more than one of yours.",
      );
      await expect(asked).toBeVisible();
      await addDataPage(page).back.click();
      await expect(
        files.sheet.getByRole('heading', {name: 'Get your file from your bank'}),
      ).toBeVisible();
      await expect(files.chosenFiles).toHaveText(/card\.csv/);
      await files.sheet.getByRole('button', {name: 'Import', exact: true}).click();
      await expect(asked).toBeVisible();
    });

    test('a new account answers the account question too', async ({page}) => {
      const sent = await watchImportPosts(page);
      await page.goto('/accounts');
      const files = statementImport(page);
      await files.open();
      await files.fileInput.setInputFiles([CARD_EXPORT]);
      const question = files.sheet.getByRole('group', {name: 'Rabobank · EUR'});
      await expect(question.getByRole('radio')).toHaveCount(3);
      await question.getByText('A new account').click();
      await files.sheet.getByRole('button', {name: 'Continue'}).click();
      await files.confirm();
      await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
      expect(JSON.parse(sentForm(sent.uploads[0]).fields.accountChoices)).toEqual({
        'Rabobank:EUR': 'new',
      });
    });

    test('a statement whose account number both accounts have is refused', async ({page}) => {
      await page.goto('/accounts');
      const files = statementImport(page);
      await files.open();
      await files.fileInput.setInputFiles([
        statementFile(
          'statement.xml',
          camt053({entries: [{amount: '-12.50', day: '2026-04-02', info: 'Example Shop'}]}),
        ),
      ]);
      await expect(files.alert).toContainText('This file fits more than one account');
      await expect(files.alert).toContainText(
        'More than one of your accounts has the account number this file names. Nothing was imported.',
      );
    });
  });
});

test.describe('a saved layout question, against a mocked API', () => {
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
        created(importSummary({filesCount: 2})),
      ],
    });
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog
      .getByTestId('bank-import-file-input')
      .setInputFiles([statement('statement.csv'), statement('statement-april.csv')]);

    const question = dialog.getByRole('group', {name: 'Example Bank · EUR'});
    const chosenFiles = dialog.getByRole('button', {name: 'Chosen files 2'});
    await expect(question).toBeVisible();
    await expect(chosenFiles).toBeVisible();
    expect(await gapBetween(question, chosenFiles)).toBeGreaterThan(12);
    await chosenFiles.click();
    await expect(statementImport(page).chosenFiles).toContainText([
      'statement.csv',
      'statement-april.csv',
    ]);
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
      await expect.poll(async () => (await rows.last().boundingBox())?.height).toBe(56);
      await expectNoHorizontalOverflow(page);
    }
    await question.getByText('A new account').click();
    await dialog.getByRole('button', {name: 'Continue'}).click();
    await importFound(dialog);

    await expect(dialog.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
    expect(JSON.parse(sentForm(api.uploads[0]).fields.accountChoices)).toEqual({
      'Example Bank:EUR': 'new',
    });
  });
});
