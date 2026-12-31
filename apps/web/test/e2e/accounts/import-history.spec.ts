import type {Page} from '@playwright/test';

import {API_URL, accountsPage, addDataPage, duplicates, expect, test} from '../../fixtures';
import {holdRequests, mockBankRefresh, mockFileImportOff} from '../../utils/api-mocks';
import {boxOf, scrollPlace, wheelIntoView} from '../../utils/layout';
import {EXAMPLE_IBAN, camt053, importStatements, statementFile} from '../../utils/statement-files';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

test('Import history on Accounts opens the imported files, and its number of duplicates to review goes down as they are answered', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        name: 'Example Holder',
        iban: EXAMPLE_IBAN,
        cashAccountType: 'CACC',
        balance: '100.00',
        transactions: [
          {
            amount: '-23.40',
            bookingDate: '2026-10-01',
            description: 'Example Grocer',
            entryReference: 'BANK-1',
          },
          {
            amount: '12.00',
            bookingDate: '2026-10-02',
            description: 'Example Refund',
            entryReference: 'BANK-2',
          },
          {
            amount: '-23.40',
            bookingDate: '2026-10-03',
            description: 'Example Grocer Outlet',
            entryReference: 'BANK-3',
          },
        ],
      },
    ],
  });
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
  await page.goto('/accounts');
  const {importHistory} = accountsPage(page);
  await expect(importHistory).toHaveText('Import history2 possible duplicates');
  const {root, heading} = addDataPage(page);
  const list = heading('Import history');
  const summary = heading('Statement imported');
  const file = root.getByRole('listitem').getByRole('button', {name: /2 possible duplicates/});

  await importHistory.click();
  await expect(list).toBeFocused();
  await file.click();
  await expect(summary).toBeFocused();
  await page.goBack();
  await expect(list).toBeFocused();
  await page.goBack();
  await expect(importHistory).toBeFocused();

  await importHistory.press('Enter');
  await file.click();
  await root.getByRole('button', {name: /^2 possible duplicates/}).click();
  const questions = duplicates(page);
  await expect(questions.question).toBeVisible();
  await questions.separate.click();
  await expect(questions.place).toHaveText('2 of 2');
  await questions.later.click();
  await expect(questions.save).toBeVisible();
  await questions.save.click();
  await expect(summary).toBeVisible();
  await page.goBack();
  await expect(list).toBeVisible();
  await page.goBack();
  await expect(importHistory).toHaveText('Import history1 possible duplicate');
  await expect(importHistory).toBeFocused();
});

test('Back from the import history finds the shares scrolled where they were', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 700});
  await mockBankRefresh(page);
  await bankData({
    accounts: Array.from({length: 20}, (_, index) => ({
      name: 'Example Holder',
      alias: `Example ${index}`,
      balance: `${1000 - index}.00`,
    })),
  });
  await importStatements(page.request, [
    statementFile(
      'statement.xml',
      camt053({entries: [{amount: '-23.40', day: '2026-10-01', info: 'Example Grocer'}]}),
    ),
  ]);
  await page.goto('/accounts');
  const {importHistory, mix, mixRows} = accountsPage(page);
  await expect(mixRows).toHaveCount(21);
  const place = () => scrollPlace(mixRows.last());
  const {x, y, width, height} = await boxOf(mix);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.wheel(0, 5000);
  await expect.poll(async () => (await place()).inView).toBe(true);
  const {scrolled} = await place();
  expect(scrolled).toBeGreaterThan(0);
  await wheelIntoView(page, importHistory);
  await importHistory.click();
  await expect(addDataPage(page).heading('Import history')).toBeFocused();
  await page.goBack();
  await expect(importHistory).toBeFocused();
  await expect.poll(async () => (await place()).scrolled).toBe(scrolled);
});

for (const {when, prepare} of [
  {when: 'nothing is imported', prepare: async () => {}},
  {when: 'this server takes no files', prepare: (page: Page) => mockFileImportOff(page, API_URL)},
])
  test(`Accounts has no import history while ${when}`, async ({page, bankData}) => {
    await mockBankRefresh(page);
    await bankData({accounts: [{name: 'Example Holder', balance: '100.00'}]});
    await prepare(page);
    const answered = page.waitForResponse(`${API_URL}/bank-imports`);
    await page.goto('/accounts');
    const {accounts, importHistory} = accountsPage(page);
    await answered;
    await expect(accounts).toHaveCount(1);
    await expect(importHistory).toHaveCount(0);
  });

async function visitAndLeave(page: Page) {
  const answered = page.waitForResponse(`${API_URL}/bank-imports`);
  await page.goto('/accounts');
  await answered;
  await expect(accountsPage(page).mixRows).toHaveCount(2);
  await page.getByRole('link', {name: 'Trends'}).click();
  await expect(page.getByRole('heading', {name: 'Trends', level: 1})).toBeVisible();
}

for (const {when, prepare, open} of [
  {when: 'on a first visit', prepare: async () => {}, open: (page: Page) => page.goto('/accounts')},
  {
    when: 'after a visit without imports',
    prepare: visitAndLeave,
    open: (page: Page) => page.goBack(),
  },
])
  test(`on a phone, an import history that is known late ${when} comes under the shares and moves nothing`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 900});
    await mockBankRefresh(page);
    await bankData({
      accounts: [
        {name: 'Example Current', balance: '600.00'},
        {name: 'Example Savings', balance: '1300.00'},
      ],
    });
    const {importHistory, mix, mixRows} = accountsPage(page);
    await prepare(page);
    await importStatements(page.request, [
      statementFile(
        'statement.xml',
        camt053({entries: [{amount: '-23.40', day: '2026-10-01', info: 'Example Grocer'}]}),
      ),
    ]);
    const release = await holdRequests(page, `${API_URL}/bank-imports`);
    try {
      await open(page);
      await expect(mixRows).toHaveCount(3);
      const before = await boxOf(mix);
      release();
      await expect(importHistory).toBeVisible();
      expect(await boxOf(mix)).toEqual(before);
      expect((await boxOf(importHistory)).y).toBeGreaterThanOrEqual(before.y + before.height);
    } finally {
      release();
    }
  });

test('a statement-file account without imports offers its first file and lists no transactions', async ({
  page,
  bankData,
}) => {
  await bankData({statementFiles: true, accounts: [{alias: 'Example Card'}]});
  await page.goto('/accounts');

  const accounts = accountsPage(page);
  await accounts.account('Example Card').click();
  const panel = accounts.panel;
  const imports = panel.getByRole('region', {name: 'Imports'});
  await expect(imports).toContainText('No imports yet');
  await expect(imports.getByRole('button', {name: 'Add a statement'})).toBeVisible();
  const transactions = panel.getByRole('region', {name: 'Transactions'});
  await expect(transactions).toContainText(
    'No transactions yetThey appear here once the account has some.',
  );
  await expect(transactions.getByRole('link', {name: 'All'})).toHaveCount(0);
});

test("an import's summary opens its possible duplicates", async ({page, bankData}) => {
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
  });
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
  await page.goto('/settings/data');

  await page
    .getByRole('region', {name: 'Imports'})
    .getByRole('listitem')
    .getByRole('button')
    .click();
  await addDataPage(page)
    .root.getByRole('button', {name: /^2 possible duplicates/})
    .click();
  await expect(addDataPage(page).heading('Is this the same transaction?')).toBeVisible();
});
