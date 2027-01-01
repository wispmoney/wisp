import type {Page} from '@playwright/test';
import type {
  BankImportDecidedRow,
  BankImportDoubtfulRow,
  ResolveBankImportDoubtfulRowRequest,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {candidate} from '../../data/bank-import-doubtful-row.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  addDataPage,
  duplicates,
  expect,
  statementImport,
  test,
} from '../../fixtures';
import {
  errorReply,
  holdRequests,
  loseReplies,
  mockBankConnections,
  rateLimited,
} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {TODAY, importSummary, mockFileImport} from '../../utils/file-import';
import {
  allOf,
  animationsSettled,
  boxOf,
  expectTheme,
  setTextSize,
  storeTheme,
} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  camt053,
  importStatements,
  statementFile,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const ACCOUNT = 'NL91 ABNA 0417 1643 00';

const SYNCED_LINE =
  "Your bank has usually sent these already, so you can skip any you're unsure of.";

const otherAccountStatement = (name: string, entries: Parameters<typeof camt053>[0]['entries']) =>
  statementFile(name, camt053({iban: OTHER_IBAN, bic: 'COBADEFF', entries}));

function watchResolves(page: Page) {
  const resolves: ResolveBankImportDoubtfulRowRequest[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (
      response.ok() &&
      url.origin === API_URL &&
      /^\/bank-imports\/[^/]+\/doubtful-rows\/[^/]+\/resolve$/.test(url.pathname)
    )
      resolves.push(response.request().postDataJSON() as ResolveBankImportDoubtfulRowRequest);
  });
  return resolves;
}

async function importOverSyncedRows(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await page.clock.setFixedTime(TODAY);
  const [{transactionIds}] = (
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          cashAccountType: 'CACC',
          transactions: [
            {
              amount: '-23.40',
              bookingDate: '2026-10-01',
              description: 'Example Grocer',
              entryReference: 'BANK-1',
            },
            {
              amount: '-23.40',
              bookingDate: '2026-10-03',
              description: 'Example Grocer Outlet',
              entryReference: 'BANK-2',
            },
            {
              amount: '12.00',
              bookingDate: '2026-10-02',
              description: 'Example Refund',
              entryReference: 'BANK-3',
            },
          ],
        },
      ],
    })
  ).bankAccounts;
  await importStatements(page.request, [
    statementFile(
      'statement.xml',
      camt053({
        entries: [
          {amount: '-23.40', day: '2026-10-01', info: 'Example Grocer', reference: 'FILE-1'},
          {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'FILE-2'},
        ],
      }),
    ),
  ]);
  await storeTheme(page, 'light');
  await page.goto('/settings/data');
  await expectTheme(page, 'light');
  return transactionIds;
}

async function importOverRemovedMatch(page: Page) {
  await importStatements(page.request, [
    otherAccountStatement('earlier.xml', [
      {amount: '-23.40', day: '2026-10-01', info: 'Example Grocer', reference: 'EARLIER-1'},
      {amount: '-3.10', day: '2026-10-03', info: 'Example Bakery', reference: 'EARLIER-3'},
      {amount: '-18.00', day: '2026-10-04', info: 'Example Florist', reference: 'EARLIER-4'},
    ]),
  ]);
  const refundImport = await importStatements(page.request, [
    otherAccountStatement('refund.xml', [
      {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'EARLIER-2'},
    ]),
  ]);
  const later = await importStatements(page.request, [
    otherAccountStatement('later.xml', [
      {amount: '-23.40', day: '2026-10-01', info: 'Example Grocer', reference: 'LATER-1'},
      {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'LATER-2'},
      {amount: '-3.10', day: '2026-10-03', info: 'Example Bakery', reference: 'LATER-3'},
      {amount: '-18.00', day: '2026-10-04', info: 'Example Florist', reference: 'LATER-4'},
    ]),
  ]);
  expect(
    (
      await page.request.delete(`${API_URL}/bank-imports/${refundImport.id}`, {
        headers: APP_ORIGIN_HEADERS,
      })
    ).status(),
  ).toBe(204);
  const questions = (await (
    await page.request.get(`${API_URL}/bank-imports/${later.id}/doubtful-rows`)
  ).json()) as BankImportDoubtfulRow[];
  const [grocerRow, refundRow] = questions;
  return {grocerRow, refundRow};
}

test.describe('possible duplicates and balances', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('asks about each possible duplicate on its own, naming the payment and what it may be', async ({
    page,
    bankData,
  }) => {
    await importOverSyncedRows(page, bankData);
    const review = duplicates(page);
    await review.open(2);

    await expect(review.place).toHaveText('1 of 2');
    await expect(review.inFile).toContainText('In the file');
    await expect(review.inFile).toContainText('Example Grocer');
    await expect(review.inFile).toContainText(/[-−]€23\.40/);
    await expect(review.inFile).toContainText('1 Oct');
    await expect(page.getByText(SYNCED_LINE)).toBeVisible();
    await expect(page.getByRole('radiogroup')).toHaveAccessibleName(
      'Which transaction is Example Grocer?',
    );
    await expect(review.matches).toHaveCount(2);
    for (const match of await allOf(review.matches)) await expect(match).not.toBeChecked();
    await expect(review.match('Example Grocer Outlet')).toHaveAccessibleDescription(
      /[-−]€23\.40\s· 3 Oct\s· 2 days later/,
    );
    await expect(review.previous).toBeDisabled();
    await expect(review.same).toBeDisabled();
    await expect(review.separate).toHaveText("No, it's another one");
    await expect(page.getByText('Choose the one it matches.')).toBeVisible();

    await expect(page.getByText('Nothing is saved until the end.')).toBeVisible();
  });

  test('Previous and Back lead to the question before with its answer, and Check later leaves without saving', async ({
    page,
    bankData,
  }) => {
    await importOverSyncedRows(page, bankData);
    const resolves = watchResolves(page);
    const review = duplicates(page);
    await review.open(2);
    await review.matches.first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(review.matches.nth(1)).toBeChecked();
    await review.match('Example Grocer Outlet').click();
    await review.same.click();
    await expect(review.question).toBeFocused();
    await expect(review.place).toHaveText('2 of 2');
    await expect(review.onlyMatch).toContainText('Example Refund');
    await expect(review.onlyMatch).toContainText('€12.00');
    await expect(review.onlyMatch).toContainText(/2 Oct\s· same day$/);
    await expect(review.matches).toHaveCount(0);
    await expect(review.same).toBeEnabled();

    await review.previous.click();
    await expect(review.place).toHaveText('1 of 2');
    await expect(review.match('Example Grocer Outlet')).toBeChecked();
    await page.goForward();
    await expect(review.place).toHaveText('2 of 2');
    await page.goBack();
    await expect(review.place).toHaveText('1 of 2');

    await review.later.click();
    await expect(review.saving).toBeFocused();
    await expect(review.answers).toHaveText([/Already in Wisp$/, /Not answered$/]);
    await review.later.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    await addDataPage(page).leave();
    await page.getByRole('region', {name: 'Imports'}).waitFor();
    await review.open(2);
    await expect(review.matches.first()).not.toBeChecked();
    await review.later.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    await expect(review.matchesFold).toHaveCount(0);
    expect(resolves).toEqual([]);
  });

  test('saves every answer at the end, then lists them under Your matches, also after a reload', async ({
    page,
    bankData,
  }) => {
    const transactionIds = await importOverSyncedRows(page, bankData);
    const resolves = watchResolves(page);
    const review = duplicates(page);
    await review.open(2);
    await review.separate.click();
    await review.separate.click();
    await expect(review.saving).toBeFocused();
    await expect(review.saving).toHaveAccessibleDescription(
      'Check your answers before you save them.',
    );
    await expect(review.answers).toHaveText([/Add separately$/, /Add separately$/]);

    await review.answers.first().getByRole('button').click();
    await expect(review.place).toHaveText('1 of 2');
    await review.match('Example Grocer Outlet').click();
    await review.same.click();
    await expect(review.answers).toHaveText([/Already in Wisp$/, /Add separately$/]);
    await expect(review.save).toHaveAccessibleName('Save 2 answers');
    expect(resolves).toEqual([]);

    const releaseList = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'GET'});
    const releaseMatches = await holdRequests(page, `${API_URL}/bank-imports/*/decided-rows`);
    try {
      await review.save.click();
      await expect(page.getByText('Loading your import…')).toBeVisible();
      releaseMatches();
      await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
      await expect(page.getByRole('button', {name: /possible duplicate/})).toHaveCount(0);
      await expect(statementImport(page).fact('New')).toContainText('1');
      await expect(statementImport(page).fact('Already in Wisp')).toContainText('1');
    } finally {
      releaseMatches();
      releaseList();
    }
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    expect(resolves).toEqual([
      {decision: 'duplicate', transactionId: transactionIds[1]},
      {decision: 'new'},
    ]);
    const expectMatches = async () => {
      await expect(review.matchesFold).toHaveAttribute('aria-expanded', 'false');
      await review.matchesFold.click();
      await expect(review.decided).toHaveText([
        /^Example Grocer1 Oct\s· Matched to Example Grocer Outlet on 3 Oct-€23.40$/,
        /^Example Refund2 Oct\s· Kept as its own transaction€12.00$/,
      ]);
    };
    await expectMatches();
    await page.reload();
    await expectMatches();
  });

  test('a save that is rate limited keeps the other answers, including one about a row nothing matches any more, and saves them on the next try', async ({
    page,
    freshAccount: _account,
  }) => {
    const {grocerRow, refundRow} = await importOverRemovedMatch(page);
    const resolves = watchResolves(page);
    await rateLimited(page, `${API_URL}/bank-imports/*/doubtful-rows/${refundRow.id}/resolve`, {
      times: 1,
      body: {statusCode: 429, message: 'Synthetic failure'},
    });
    await page.goto('/settings/data');
    const review = duplicates(page);
    await review.open(4);
    await expect(page.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(review.onlyMatch).toContainText('Example Grocer');
    await review.same.click();
    await expect(page.getByText('Nothing already in Wisp matches it now')).toBeVisible();
    await expect(review.matches).toHaveCount(0);
    await expect(review.same).toHaveCount(0);
    await review.separate.click();
    await review.separate.click();
    await review.separate.click();
    await review.save.click();

    await expect(review.answers).toHaveCount(3);
    await expect(page.getByText(/^Too many requests/).filter({visible: true})).toBeVisible();
    await expect(review.save).toHaveAccessibleName('Try again');
    await expect(review.save).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(review.answers).toHaveText([
      /^Example Refund.*Not saved$/,
      /Add separately$/,
      /Add separately$/,
    ]);

    await review.save.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    expect(resolves).toEqual([
      {decision: 'duplicate', transactionId: grocerRow.candidates[0].id},
      {decision: 'new'},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('an answer that fails to save is named and saved on the next try, and one not given stays for later', async ({
    page,
    freshAccount: _account,
  }) => {
    const {refundRow} = await importOverRemovedMatch(page);
    const resolves = watchResolves(page);
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows/${refundRow.id}/resolve`, {
      times: 1,
      body: {statusCode: 500, message: 'Synthetic failure'},
    });
    await page.goto('/settings/data');
    const review = duplicates(page);
    await review.open(4);
    for (const answer of [review.same, review.separate, review.separate]) await answer.click();
    await expect(review.place).toHaveText('4 of 4');
    await review.later.click();
    await expect(review.saving).toBeVisible();
    await expect(review.answers.last()).toHaveText(/Not answered$/);
    await review.save.click();

    await expect(review.answers).toHaveText([
      /^Example Refund.*Not saved$/,
      /^Example Florist.*Not answered$/,
    ]);
    await expect(
      page.getByText("Couldn't save 1 answer. Try again.").filter({visible: true}),
    ).toBeVisible();
    await expect(review.save).toHaveAccessibleName('Try again');
    expect(resolves).toHaveLength(2);

    await review.save.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    await expect(page.getByRole('button', {name: /^1 possible duplicate/})).toBeVisible();
    await expect(review.matchesFold).toHaveAccessibleName(/3$/);
    expect(resolves).toHaveLength(3);
  });

  const statementOf = (iban: string, name = 'statement.xml') =>
    statementFile(
      name,
      camt053({iban, entries: [{amount: '-12.50', day: '2026-10-02', info: 'Example Shop'}]}),
    );

  async function importWithoutBalance(page: Page, ibans = [EXAMPLE_IBAN]) {
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles(
      ibans.map((iban, index) => statementOf(iban, `statement-${index}.xml`)),
    );
    await files.confirm();
    const prompt = files.balance;
    return {files, prompt, field: prompt.getByRole('textbox')};
  }

  test('asks for the balance today of an imported account that has none, and saves it in place', async ({
    page,
    freshAccount: _account,
  }) => {
    const amounts: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        url.origin === API_URL &&
        /^\/bank-connections\/[^/]+\/accounts\/[^/]+\/balance$/.test(url.pathname)
      )
        amounts.push((request.postDataJSON() as {amount: string}).amount);
    });
    const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*/balance`);
    const {files, prompt, field} = await importWithoutBalance(page);
    await expect(field).toHaveAccessibleName("What's your balance today? EUR");
    await expect(field).toHaveAccessibleDescription(
      'Earlier balances are worked out from your transactions.',
    );
    const save = prompt.getByRole('button');
    await expect(save).toBeDisabled();

    try {
      await field.fill('1250,40');
      await save.click();
      await expect(save).toHaveText(/Saving…/);
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      await expect(save).toBeFocused();
    } finally {
      release();
    }

    await expect(prompt.getByRole('status')).toHaveText('Saved');
    await expect(save).toHaveAccessibleName('Saved');
    await expect(save).toBeFocused();
    await expect(field).toHaveValue('1250,40');
    expect(amounts).toEqual(['1250.40']);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await files.done.click();
    await expect(files.sheet).toBeHidden();
    const accounts = accountsPage(page);
    await expect(accounts.account(ACCOUNT)).toContainText('€1,250.40');
    await accounts.account(ACCOUNT).click();
    await expect(accounts.panel).toContainText('€1,250.40');
    await expect(accounts.edit('Balance')).toContainText(/Entered \d/);
  });

  test('an amount that is no balance is refused under the field, which stays ready to correct', async ({
    page,
    freshAccount: _account,
  }) => {
    const {prompt, field} = await importWithoutBalance(page);
    await field.fill('1250.405');
    await field.press('Enter');
    await expect(field).toHaveAccessibleDescription(
      'Enter an amount. Use digits with at most two decimals, such as 1250.00 or -40.50.',
    );
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toBeFocused();
    await field.fill('1250.40');
    await expect(field).not.toHaveAttribute('aria-invalid');
    await expect(prompt.getByRole('button')).toHaveAccessibleName('Save');
  });

  test('asks for one balance when several accounts have none, and says where the others go', async ({
    page,
    freshAccount: _account,
  }) => {
    const {files, field} = await importWithoutBalance(page, [EXAMPLE_IBAN, OTHER_IBAN]);
    await expect(files.balance).toHaveCount(1);
    await expect(field).toHaveAccessibleName(/^Balance of .+ today EUR$/);
    await expect(files.balance.getByText('Add the other balances from Accounts.')).toBeVisible();
    await files.done.click();
    await expect(files.sheet).toBeHidden();
  });

  test('a balance that is refused or fails to save says why under it, with what was typed', async ({
    page,
    freshAccount: _account,
  }) => {
    const balance = `${API_URL}/bank-connections/*/accounts/*/balance`;
    await errorReply(page, balance, {
      status: 409,
      times: 1,
      body: {statusCode: 409, message: 'Refused.', code: 'balance_from_bank'},
    });
    const {prompt, field} = await importWithoutBalance(page);
    const save = prompt.getByRole('button');
    await field.fill('-40.5');
    await save.click();
    await expect(field).toHaveAccessibleDescription(/^This account's balance comes from its bank/);
    await expect(save).toHaveAccessibleName('Save');
    await expect(field).toHaveValue('-40.5');

    await page.unroute(balance);
    await errorReply(page, balance, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await save.click();
    await expect(field).toHaveAccessibleDescription(
      "Couldn't confirm it. Check it before you try again.",
    );
    await expect(save).toHaveAccessibleName('Try again');
    await expect(save).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await page.unroute(balance);
    await save.click();
    await expect(save).toHaveAccessibleName('Saved');
  });

  async function loseBalanceAnswer(page: Page, {arrives}: {arrives: boolean}) {
    const {prompt, field} = await importWithoutBalance(page);
    const save = prompt.getByRole('button');
    const lost = await loseReplies(page, `${API_URL}/bank-connections/*/accounts/*/balance`, {
      arrives,
      times: 1,
    });
    await field.fill('1250,4');
    await save.click();
    await expect.poll(() => lost.length).toBe(1);
    return {field, save};
  }

  test('a balance whose save got no answer shows as saved once the account has it', async ({
    page,
    freshAccount: _account,
  }) => {
    const {field, save} = await loseBalanceAnswer(page, {arrives: true});
    await expect(save).toHaveAccessibleName('Saved');
    await expect(field).toHaveValue('1250,4');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('a balance whose save got no answer is to be checked, and can be tried again, while the account has none', async ({
    page,
    freshAccount: _account,
  }) => {
    const {field, save} = await loseBalanceAnswer(page, {arrives: false});
    await expect(field).toHaveAccessibleDescription(
      "Couldn't confirm it. Check it before you try again.",
    );
    await expect(save).toHaveAccessibleName('Try again');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await save.click();
    await expect(save).toHaveAccessibleName('Saved');
  });

  test('turns on a monthly reminder for the next file, on a chosen day, and off again', async ({
    page,
    freshAccount: _account,
  }) => {
    const {files} = await importWithoutBalance(page);
    const reminder = files.reminder;
    const day = files.reminderDay;
    await expect(reminder).not.toBeChecked();
    await expect(reminder).toHaveAccessibleDescription('By email, off');
    await expect(day).toBeHidden();
    const doneAt = await boxOf(files.done);

    await errorReply(page, `${API_URL}/import-reminders/*`, {
      method: 'PUT',
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await reminder.click();
    await expect(reminder).toHaveAccessibleDescription(/Couldn't save the reminder. Try again.$/);
    await expect(reminder).not.toBeChecked();
    await expect(reminder).toBeFocused();

    await reminder.click();
    await expect(reminder).toBeChecked();
    await expect(reminder).toHaveAccessibleDescription(/^Next email on \d+ [A-Z][a-z]+$/);
    await expect(day).toHaveAccessibleName('Send on the 1st');
    await files.pickReminderDay('17th');
    await expect(reminder).toHaveAccessibleDescription(/^Next email on 17 /);
    await expect(day).toHaveAccessibleName('Send on the 17th');
    expect((await boxOf(files.done)).y).toBeCloseTo(doneAt.y, 0);

    await page.reload();
    await expect(reminder).toBeChecked();
    await expect(day).toHaveAccessibleName('Send on the 17th');
    await reminder.click();
    await expect(reminder).toHaveAccessibleDescription('By email, off');
    await expect(day).toBeHidden();
  });
});

test.describe('a row a later bank sync sent too, against a mocked API', () => {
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

  test('says the row is in Wisp twice until the answer is saved', async ({page}) => {
    const rows: BankImportDoubtfulRow[] = [
      {
        id: '00000000-0000-4000-8000-000000000603',
        bankAccountId: MOCK_CONNECTION.bankAccounts[0].id,
        row: fileRow({date: '2026-10-01', amount: '-3.10', description: 'Example Bakery'}),
        candidates: [
          candidate({
            id: '00000000-0000-4000-8000-000000000704',
            date: '2026-10-01',
            amount: '-3.10',
            description: 'Example Bakery Amsterdam',
          }),
        ],
        importedTransactionId: '00000000-0000-4000-8000-000000000801',
      },
    ];
    const api = await mockFileImport(page, {
      imports: [importSummary({rowsDoubtful: 1})],
      doubtfulRows: rows,
    });
    await page.goto('/settings/data');
    const review = duplicates(page);
    await review.open(1);
    await expect(
      page.getByText(
        "It's in Wisp twice, from the file and from your bank. Until you answer, both count in your totals.",
      ),
    ).toBeVisible();
    await expect(page.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(review.inFile).toContainText('In the file, already in Wisp');
    await expect(page.getByRole('heading', {name: 'Your bank also sent'})).toBeVisible();
    await expect(review.separate).toHaveText("No, it's another one");
    await review.separate.click();
    await expect(review.answers).toHaveText([/Keep both$/]);
    await page.goBack();
    await review.same.click();
    await review.save.click();
    await expect(addDataPage(page).heading('Statements imported')).toBeVisible();
    expect(api.resolves).toEqual([
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000000704'},
    ]);
  });

  test('forty possible duplicates stay usable on a phone, one at a time, with every answer in the list', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockBankConnections(page, [MOCK_CONNECTION]);
    const rows = Array.from({length: 40}, (_, index): BankImportDoubtfulRow => {
      const date = format(addDays(new Date(2026, 8, 1), index), 'yyyy-MM-dd');
      const payment = {date, amount: (-4.2 - index).toFixed(2)};
      const id = String(index).padStart(3, '0');
      return {
        id: `00000000-0000-4000-8000-000000001${id}`,
        bankAccountId: MOCK_CONNECTION.bankAccounts[0].id,
        row: fileRow({...payment, description: `Example Payee ${index + 1}`}),
        candidates: [
          candidate({
            ...payment,
            id: `00000000-0000-4000-8000-000000002${id}`,
            description: `Example Payee ${index + 1}`,
          }),
        ],
        importedTransactionId: null,
      };
    });
    const api = await mockFileImport(page, {
      imports: [importSummary({rowsDoubtful: 40})],
      doubtfulRows: rows,
    });
    await page.goto('/settings/data');
    const review = duplicates(page);
    await review.open(40);
    for (const place of ['1 of 40', '2 of 40', '3 of 40']) {
      await expect(review.place).toHaveText(place);
      await expect(review.same).toBeInViewport();
      await review.same.click();
    }
    await review.later.click();
    await expect(review.answers).toHaveCount(40);
    await expect(review.save).toBeInViewport();
    await review.answers.last().getByRole('button').click();
    await expect(review.place).toHaveText('40 of 40');
    await expect(review.onlyMatch).toContainText('Example Payee 40');
    await review.separate.click();
    await expect(review.save).toHaveAccessibleName('Save 4 answers');
    await review.save.click();
    await expect(addDataPage(page).heading('Statements imported')).toBeVisible();
    expect(api.resolves).toHaveLength(4);
    await page.goBack();
    await expect(page.getByRole('region', {name: 'Imports'})).toBeVisible();
  });

  test('an old import opened from the list waits a second for its matches, then moves nothing when they arrive, fail or load on the next try', async ({
    page,
  }) => {
    const payment = {date: '2026-06-02', amount: '-5.00', description: 'Example Shop'};
    const decided = (id: number, match: Partial<BankImportDecidedRow>): BankImportDecidedRow => ({
      id: `00000000-0000-4000-8000-00000000080${id}`,
      bankAccountId: MOCK_CONNECTION.bankAccounts[0].id,
      row: fileRow(payment),
      decision: 'duplicate',
      transaction: null,
      ...match,
    });
    const summary = importSummary({rowsDoubtful: 0});
    await mockFileImport(page, {
      imports: [summary],
      decidedRows: [
        decided(1, {}),
        decided(2, {decision: 'new'}),
        decided(3, {
          transaction: candidate({...payment, id: '00000000-0000-4000-8000-000000000810'}),
        }),
      ],
    });
    const decidedUrl = `${API_URL}/bank-imports/*/decided-rows`;
    let fails = true;
    await errorReply(page, decidedUrl, {
      status: 404,
      when: () => fails,
      body: {statusCode: 404, message: 'Synthetic failure'},
    });
    const release = await holdRequests(page, decidedUrl);
    const review = duplicates(page);
    await page.setViewportSize({width: 320, height: 800});
    await setTextSize(page, '150%');
    await page.goto('/settings/data');
    await page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files?\s·/})
      .click();
    const {done} = statementImport(page);
    const pageLength = async () => {
      const top = await boxOf(root.getByRole('heading', {level: 1}));
      const end = await boxOf(root.getByRole('button', {name: 'What happens with your data'}));
      return end.y - top.y;
    };
    const {root} = addDataPage(page);
    let before: number;
    try {
      await expect(page.getByText('Loading your import…')).toBeVisible();
      await expect(done).toHaveCount(0);
      await expect(done).toBeVisible();
      await expect(review.matchesFold).toHaveCount(0);
      before = await pageLength();
    } finally {
      release();
    }
    await expect(page.getByText("Couldn't load your matches")).toBeVisible();
    await animationsSettled(root);
    expect(await pageLength()).toBeCloseTo(before, 0);

    fails = false;
    await addDataPage(page).root.getByRole('button', {name: 'Try again'}).click();
    await expect(review.matchesFold).toBeVisible();
    await animationsSettled(root);
    expect(await pageLength()).toBeCloseTo(before, 0);
    await review.matchesFold.click();
    await expect(review.decided).toHaveText([
      /Matched to a transaction that was deleted since-€5.00$/,
      /Kept as its own transaction, deleted since-€5.00$/,
      /Matched to Example Shop on 2 Jun-€5.00$/,
    ]);
  });
});
