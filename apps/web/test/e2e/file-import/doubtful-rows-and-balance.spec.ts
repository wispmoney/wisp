import type {Page} from '@playwright/test';
import type {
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
  expect,
  statementImport,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, mockBankConnections, rateLimited} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {TODAY, expectCurrencyInside, importSummary, mockFileImport} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  expectOnCard,
  expectTheme,
  pastTheCover,
  storeTheme,
} from '../../utils/layout';
import {overSettings} from '../../utils/settings';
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

async function openReview(page: Page, count: number) {
  await page
    .getByRole('region', {name: 'Imports'})
    .getByRole('button', {name: /files? ·/})
    .filter({hasText: 'possible duplicate'})
    .click();
  const dialog = overSettings(page);
  const title = new RegExp(`^Review ${count} possible duplicates?$`);
  await dialog.getByRole('button', {name: title}).click();
  await expect(dialog.getByRole('heading', {name: title})).toBeVisible();
  return {
    dialog,
    blocks: dialog.getByRole('list', {name: 'Possible duplicates'}).locator(':scope > li'),
  };
}

async function importOverSyncedRows(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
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

  test('reviews doubtful rows in place, each with the transactions it may match and none chosen yet', async ({
    page,
    bankData,
  }) => {
    await importOverSyncedRows(page, bankData);
    const {dialog, blocks} = await openReview(page, 2);

    await expect(blocks).toHaveCount(2);
    const first = blocks.nth(0);
    await animationsSettled(dialog);
    await expectOnCard(dialog);
    await expect(dialog.getByText(SYNCED_LINE)).toBeVisible();
    await expect(dialog.getByText(/^Some are in Wisp twice/)).toHaveCount(0);
    await expect(first).toContainText('Example Grocer');
    await expect(first).toContainText('1 Oct · from the file');
    await expect(first).toContainText('Same as one of these?');
    await expect(first.getByText('1 Oct · same day')).toBeVisible();
    await expect(first.getByText('3 Oct · 2 days later')).toBeVisible();
    const firstChoices = first.getByRole('radio');
    await expect(firstChoices).toHaveCount(3);
    for (const choice of await firstChoices.all()) await expect(choice).not.toBeChecked();
    await expect(firstChoices.nth(2)).toHaveAccessibleName("No, it's a new transaction");
    await expect(dialog.getByRole('button', {name: /^Save/})).toBeDisabled();

    const amounts = first.getByText(/^[-−]€23\.40$/);
    await expect(amounts).toHaveCount(3);
    const rights = await Promise.all(
      (await amounts.all()).map(async (amount) => {
        const box = await boxOf(amount);
        return Math.round(box.x + box.width);
      }),
    );
    expect(new Set(rights).size).toBe(1);
    const footer = dialog.getByRole('button', {name: /^Save/}).locator('..');
    expect(await pastTheCover(footer, blocks)).toEqual([]);
  });

  test('changes a choice, saves every answer and returns to the summary', async ({
    page,
    bankData,
  }) => {
    const transactionIds = await importOverSyncedRows(page, bankData);
    const resolves = watchResolves(page);
    const {dialog, blocks} = await openReview(page, 2);
    const [first, second] = [blocks.nth(0), blocks.nth(1)];
    const firstChoices = first.getByRole('radio');
    const save = dialog.getByRole('button', {name: /^Save/});

    await first.getByText("It's a new transaction").click();
    await expect(firstChoices.nth(2)).toBeChecked();
    await firstChoices.nth(2).press('ArrowUp');
    await expect(firstChoices.nth(1)).toBeChecked();
    await expect(firstChoices.nth(2)).not.toBeChecked();
    await first.getByText('Example Grocer Outlet').click();
    await expect(
      first.getByRole('radio', {name: 'Same as Example Grocer Outlet on 3 Oct'}),
    ).toBeChecked();
    await expect(save).toHaveText('Save answer');
    await second.getByText("It's a new transaction").click();
    await expect(save).toHaveText('Save 2 answers');
    expect(resolves).toEqual([]);

    const releaseList = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'GET'});
    try {
      await save.click();
      await expect(dialog.getByRole('heading', {name: 'Imported 1 file'})).toBeVisible();
      await expect(dialog.getByText('Possible duplicates')).toHaveCount(0);
      await expect(dialog.getByText('New transactions', {exact: true}).locator('..')).toContainText(
        '1',
      );
      await expect.poll(() => releaseList.held.length).toBeGreaterThan(0);
    } finally {
      releaseList();
    }
    expect(resolves).toEqual([
      {decision: 'duplicate', transactionId: transactionIds[1]},
      {decision: 'new'},
    ]);
  });

  test('a save that is rate limited keeps the unsaved answers chosen, including a row nothing matches any more, and saves them on the next try', async ({
    page,
    freshAccount: _account,
  }) => {
    const {grocerRow, refundRow} = await importOverRemovedMatch(page);
    const resolves = watchResolves(page);
    await rateLimited(page, `${API_URL}/bank-imports/*/doubtful-rows/${refundRow.id}/resolve`, {
      times: 1,
      body: {statusCode: 429, message: 'Synthetic failure'},
    });
    await storeTheme(page, 'dark');
    await page.goto('/settings/data');
    await expectTheme(page, 'dark');
    const {dialog, blocks} = await openReview(page, 4);
    const [grocer, refund, bakery] = [0, 1, 2].map((index) => blocks.nth(index));
    await expect(blocks).toHaveCount(4);
    await animationsSettled(dialog);
    await expectOnCard(dialog);
    await expect(dialog.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(refund).toContainText('Nothing already in Wisp matches it now');
    await expect(refund.getByRole('radio')).toHaveCount(1);

    await grocer.getByText('Example Grocer', {exact: true}).last().click();
    await refund.getByText("It's a new transaction").click();
    await bakery.getByText("It's a new transaction").click();
    await expect(dialog.getByText('1 left for later')).toBeVisible();
    await dialog.getByRole('button', {name: 'Save 3 answers'}).click();

    await expect(grocer.getByRole('status')).toHaveText(
      'Marked as the same as Example Grocer on 1 Oct',
    );
    await expect(grocer.getByRole('radio')).toHaveCount(0);
    await expect(toasts(page)).toHaveText(/^Too many requests/);
    await expect(dialog.getByRole('button', {name: 'Save 2 answers'})).toBeEnabled();
    await expect(refund.getByRole('alert')).toHaveCount(0);
    await expect(bakery.getByRole('radio', {name: "It's a new transaction"})).toBeChecked();

    await dialog.getByRole('button', {name: 'Save 2 answers'}).click();
    await expect(refund.getByRole('status')).toHaveText('Kept as new');
    await expect(bakery.getByRole('status')).toHaveText('Kept as new');
    expect(resolves).toEqual([
      {decision: 'duplicate', transactionId: grocerRow.candidates[0].id},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('keeps a doubtful row whose answer failed open with its choice, saves only the rows with one, and saves it on the next try', async ({
    page,
    freshAccount: _account,
  }) => {
    const {grocerRow, refundRow} = await importOverRemovedMatch(page);
    const resolves = watchResolves(page);
    await errorReply(page, `${API_URL}/bank-imports/*/doubtful-rows/${refundRow.id}/resolve`, {
      times: 1,
      body: {statusCode: 500, message: 'Synthetic failure'},
    });
    await page.goto('/settings/data');
    const {dialog, blocks} = await openReview(page, 4);
    const [grocer, refund, bakery, florist] = [0, 1, 2, 3].map((index) => blocks.nth(index));

    await grocer.getByText('Example Grocer', {exact: true}).last().click();
    await refund.getByText("It's a new transaction").click();
    await bakery.getByText("It's a new transaction").click();
    await dialog.getByRole('button', {name: 'Save 3 answers'}).click();

    await expect(grocer.getByRole('status')).toHaveText(
      'Marked as the same as Example Grocer on 1 Oct',
    );
    await expect(bakery.getByRole('status')).toHaveText('Kept as new');
    await expect(refund.getByRole('alert')).toHaveText(
      "Couldn't save this answer. Save to try again.",
    );
    expect(await countAfterToasts(page, page.getByText(/Couldn.t save/))).toBe(1);
    await expect(refund.getByRole('radio', {name: "It's a new transaction"})).toBeChecked();
    for (const choice of await florist.getByRole('radio').all())
      await expect(choice).not.toBeChecked();
    await expect(dialog.getByRole('heading', {name: 'Review 4 possible duplicates'})).toBeVisible();

    await dialog.getByRole('button', {name: 'Save answer'}).click();
    await expect(refund.getByRole('status')).toHaveText('Kept as new');
    await expect(florist.getByRole('radio')).toHaveCount(2);
    await expect(dialog.getByRole('button', {name: 'Save answer'})).toBeDisabled();
    expect(resolves).toEqual([
      {decision: 'duplicate', transactionId: grocerRow.candidates[0].id},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('shows a long list of rows to check 50 at a time, and choices on every shown row are saved', async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width: 390, height: 844});
    const payments = Array.from({length: 120}, (_, index) => ({
      day: format(addDays(new Date(2026, 5, 1), index), 'yyyy-MM-dd'),
      amount: (-4.2 - index / 100).toFixed(2),
      info: `Example Payee ${index + 1}`,
      index,
    }));
    await importStatements(page.request, [
      otherAccountStatement(
        'earlier.xml',
        payments.map(({day, amount, info, index}) => ({
          amount,
          day,
          info,
          reference: `EARLIER-${index}`,
        })),
      ),
    ]);
    const later = await importStatements(page.request, [
      otherAccountStatement(
        'later.xml',
        payments.map(({day, amount, info, index}) => ({
          amount,
          day,
          info,
          reference: `LATER-${index}`,
        })),
      ),
    ]);
    const questions = (await (
      await page.request.get(`${API_URL}/bank-imports/${later.id}/doubtful-rows`)
    ).json()) as BankImportDoubtfulRow[];
    const resolves = watchResolves(page);
    await page.goto('/settings/data');
    const {dialog, blocks} = await openReview(page, 120);

    await expect(dialog.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(blocks).toHaveCount(50);
    await expect(blocks.last()).toContainText('Example Payee 50');
    await blocks.nth(0).getByText("It's a new transaction").click();
    await blocks.nth(49).getByText('Example Payee 50', {exact: true}).last().click();
    const save = dialog.getByRole('button', {name: /^Save/});
    await expect(save).toHaveText('Save 2 answers');

    await dialog.getByRole('button', {name: 'Show 50 more'}).click();
    await expect(blocks).toHaveCount(100);
    await expect(blocks.nth(50).getByRole('radio').first()).toBeFocused();
    await expect
      .poll(async () => {
        const [row, choice, bar] = await Promise.all([
          boxOf(blocks.nth(50)),
          boxOf(blocks.nth(50).locator('label').first()),
          boxOf(save.locator('..')),
        ]);
        return row.y >= 0 && choice.y + choice.height <= bar.y;
      })
      .toBe(true);
    await expect(blocks.nth(0).getByRole('radio', {name: "It's a new transaction"})).toBeChecked();
    await blocks.nth(50).getByText("It's a new transaction").click();
    await expect(save).toHaveText('Save 3 answers');

    await dialog.getByRole('button', {name: 'Show 20 more'}).focus();
    await page.keyboard.press('Enter');
    await expect(blocks).toHaveCount(120);
    await expect(blocks.nth(100).getByRole('radio').first()).toBeFocused();
    await expect(dialog.getByRole('button', {name: /^Show \d+ more$/})).toHaveCount(0);
    await blocks.nth(119).getByText("It's a new transaction").click();
    await expect(save).toHaveText('Save 4 answers');
    await expect(dialog.getByText('116 left for later')).toBeVisible();

    await save.click();
    await expect(blocks.nth(119).getByRole('status')).toHaveText('Kept as new');
    await expect(blocks.nth(49).getByRole('status')).toHaveText(
      'Marked as the same as Example Payee 50 on 20 Jul',
    );
    await expect(blocks).toHaveCount(120);
    await expect(blocks.nth(1).getByRole('radio')).toHaveCount(2);
    await expect(
      dialog.getByRole('heading', {name: 'Review 120 possible duplicates'}),
    ).toBeVisible();
    expect(resolves).toEqual([
      {decision: 'new'},
      {decision: 'duplicate', transactionId: questions[49].candidates[0].id},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('asks for the balance today of an imported-files account that has none, and saves it in place', async ({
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
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile(
        'statement.xml',
        camt053({entries: [{amount: '-12.50', day: '2026-10-02', info: 'Example Shop'}]}),
      ),
    ]);
    await files.confirm();

    const prompt = files.sheet.getByRole('region', {name: 'Balances'});
    const field = prompt.getByLabel(`Balance of ${ACCOUNT} today`);
    await expect(field).toBeVisible();
    await expect(
      prompt.getByText('Earlier balances are worked out from your transactions.'),
    ).toBeVisible();
    await expectCurrencyInside(field, 'EUR');
    const [fieldBox, saveBox] = await Promise.all([
      boxOf(field),
      boxOf(prompt.getByRole('button', {name: 'Save'})),
    ]);
    expect(saveBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
    await expect(page.getByRole('dialog')).toHaveCount(1);

    await field.fill('1250.405');
    await prompt.getByRole('button', {name: 'Save'}).click();
    await expect(prompt.getByRole('alert')).toContainText('Enter an amount');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(amounts).toEqual([]);

    try {
      await field.fill('1250,40');
      await expect(prompt.getByRole('alert')).toHaveCount(0);
      await prompt.getByRole('button', {name: 'Save'}).click();
      await expect(prompt.getByRole('button', {name: 'Saving…'})).toBeDisabled();
    } finally {
      release();
    }

    await expect(prompt.getByRole('status')).toContainText('€1,250.40');
    await expect(prompt.getByRole('status')).toContainText('Saved');
    await expect(field).toHaveCount(0);
    expect(amounts).toEqual(['1250.40']);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await files.done.click();
    await expect(files.sheet).toBeHidden();
    const accounts = accountsPage(page);
    await expect(accounts.account(ACCOUNT)).toContainText('€1,250.40');
    await accounts.account(ACCOUNT).click();
    await expect(accounts.panel).toContainText('€1,250.40');
    await expect(
      accounts.panel.getByRole('button', {name: `Edit balance of ${ACCOUNT}`}),
    ).toBeVisible();
  });

  test('closes the summary without a balance, and a refused save says why', async ({
    page,
    freshAccount: _account,
  }) => {
    await errorReply(page, `${API_URL}/bank-connections/*/accounts/*/balance`, {
      status: 409,
      body: {statusCode: 409, message: 'Refused.', code: 'balance_from_bank'},
    });
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile(
        'statement.xml',
        camt053({entries: [{amount: '-12.50', day: '2026-10-02', info: 'Example Shop'}]}),
      ),
    ]);
    await files.confirm();
    const prompt = files.sheet.getByRole('region', {name: 'Balances'});
    await prompt.getByLabel(`Balance of ${ACCOUNT} today`).fill('-40.5');
    await prompt.getByRole('button', {name: 'Save'}).click();

    await expect(toasts(page)).toContainText("This account's balance comes from its bank");
    await expect(prompt.getByRole('button', {name: 'Save'})).toBeEnabled();
    await files.done.click();
    await expect(files.sheet).toBeHidden();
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
    const {dialog, blocks} = await openReview(page, 1);
    await expect(
      dialog.getByText(
        'Some are in Wisp twice, from the file and from your bank. Until you answer, both count in your totals.',
      ),
    ).toBeVisible();
    await expect(dialog.getByText(SYNCED_LINE)).toHaveCount(0);
    const row = blocks.first();
    await expect(row).toContainText('1 Oct · from the file, already in Wisp');
    await expect(row).toContainText('Your bank also sent');
    await expect(row.getByRole('radio').nth(1)).toHaveAccessibleName(
      'Different payments, keep both',
    );
    await row.getByText('Example Bakery Amsterdam').click();
    await dialog.getByRole('button', {name: 'Save answer'}).click();
    await expect(dialog.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
    expect(api.resolves).toEqual([
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000000704'},
    ]);
  });
});
