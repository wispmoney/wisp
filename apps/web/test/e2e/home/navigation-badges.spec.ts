import type {Page} from '@playwright/test';
import type {Account, BankConnectionAspsp, TestBankDataRequest} from '@wisp/contracts';

import {expect, home, test} from '../../fixtures';
import {fulfillJson, mockApi, stackSetting} from '../../utils/api-mocks';

const NOW = new Date('2026-11-05T12:00:00.000Z');
const SYNCED = '2026-11-05T11:00:00.000Z';

const consentEndingIn = (days: number) =>
  new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

const toCategorize = (
  count: number,
): NonNullable<TestBankDataRequest['accounts'][0]['transactions']> =>
  Array.from({length: count}, (_, index) => ({
    amount: '-12.00',
    bookingDate: `2026-11-0${index + 1}`,
    counterpartyName: `Example Shop ${index + 1}`,
    category: 'NEEDS_REVIEW',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
  }));

const accountsLink = (page: Page, name: string) =>
  page.getByRole('navigation', {name: 'Primary'}).first().getByRole('link', {name, exact: true});

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(NOW);
});

test('Transactions counts what is uncategorized and Accounts flags a bank to reconnect', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    accounts: [{balance: '24300.00', transactions: toCategorize(3)}],
  });
  await bankData({
    bankName: 'Sample Bank',
    syncedAt: SYNCED,
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
    accounts: [{balance: '24300.00'}],
  });
  await page.goto('/');

  const primary = page.getByRole('navigation', {name: 'Primary'}).first();
  const transactions = primary.getByRole('link', {name: 'Transactions, 3 uncategorized'});
  await expect(transactions.getByText('3', {exact: true}).filter({visible: true})).toBeVisible();
  await expect(accountsLink(page, 'Accounts, a bank needs attention')).toBeVisible();
  await expect(home(page).balance).toContainText('€48,600.00');

  await transactions.click();
  await expect(page).toHaveURL(/\/transactions/);
});

test('without bank sync, banks left from before flag nothing, ask for nothing and date their balance', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2025-10-14T09:00:00.000Z',
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
    accounts: [{balance: '24300.00', transactions: toCategorize(3)}],
  });
  await bankData({syncedAt: SYNCED, consentValidUntil: consentEndingIn(3), accounts: [{}]});
  await stackSetting(page, '**/accounts/me', async (route) => {
    const response = await route.fetch();
    const account = (await response.json()) as Account;
    await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
  });
  await page.goto('/');

  const primary = page.getByRole('navigation', {name: 'Primary'}).first();
  await expect(primary.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
  await expect(primary.getByRole('link', {name: /attention|reconnecting/})).toHaveCount(0);
  await expect(home(page).section('Needs you').getByRole('listitem')).toHaveText([
    /^3 uncategorized/,
  ]);
  await expect(home(page).balance).toContainText('€24,300.00Updated 14 Oct 2025');
});

test('Accounts flags a bank whose consent ends within a week, and its row asks to reconnect', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    consentValidUntil: consentEndingIn(3),
    accounts: [{balance: '24300.00'}],
  });
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', []);
  await page.goto('/');
  const connections = accountsLink(page, 'Accounts, a bank needs reconnecting soon');
  await expect(connections).toBeVisible();

  await connections.click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(
    page.getByRole('main').getByText('Access ends in 3 days · reconnect to keep syncing'),
  ).toBeVisible();
});

test('a bank with a sync problem whose consent ends soon leads with reconnecting', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    syncStatus: 'RATE_LIMITED',
    consentValidUntil: consentEndingIn(3),
    accounts: [{balance: '24300.00'}],
  });
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', []);
  await page.goto('/accounts');
  await expect(page.getByRole('main').getByText(/^Access ends in 3 days/)).toHaveCount(1);
});

for (const {name, banks, label, marks} of [
  {
    name: 'consent ending in 10 days carries no badge',
    banks: [{consentValidUntil: consentEndingIn(10)}],
    label: 'Accounts',
    marks: 0,
  },
  {
    name: 'several banks ending soon read as a count',
    banks: [{consentValidUntil: consentEndingIn(1)}, {consentValidUntil: consentEndingIn(6)}],
    label: 'Accounts, 2 banks need reconnecting soon',
    marks: 1,
  },
  {
    name: 'a bank with a sync problem whose consent also ends soon is named for both',
    banks: [
      {
        consentValidUntil: consentEndingIn(3),
        syncStatus: 'RATE_LIMITED',
        syncedAt: '2026-11-03T11:00:00.000Z',
      },
    ],
    label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    marks: 1,
  },
  {
    name: 'a broken bank and one ending soon are named together',
    banks: [{status: 'EXPIRED', syncStatus: 'EXPIRED'}, {consentValidUntil: consentEndingIn(3)}],
    label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    marks: 1,
  },
] satisfies {
  name: string;
  banks: Omit<TestBankDataRequest, 'accounts'>[];
  label: string;
  marks: number;
}[]) {
  test(`Accounts badge: ${name}`, async ({page, bankData}) => {
    for (const bank of banks)
      await bankData({syncedAt: SYNCED, ...bank, accounts: [{balance: '100.00'}]});
    await page.goto('/');
    const link = accountsLink(page, label);
    await expect(link).toBeVisible();
    await expect(link.locator('i')).toHaveCount(marks);
  });
}

test('without anything to categorize or reconnect, the tabs carry no badge and Needs you steps aside', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    accounts: [
      {
        balance: '24300.00',
        transactionsFetchedThrough: '2026-11-05',
        transactions: [
          {amount: '-20.00', bookingDate: '2026-11-02', counterpartyName: 'Example Shop'},
          {
            amount: '-30.00',
            bookingDate: '2026-11-03',
            counterpartyName: 'Example Market',
            category: 'GROCERIES',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
        ],
      },
    ],
  });
  await page.goto('/');
  const primary = page.getByRole('navigation', {name: 'Primary'}).first();
  await expect(home(page).figure).toBeVisible();
  await expect(home(page).section('Latest transactions').getByRole('listitem')).toHaveCount(2);
  await expect(home(page).section('Needs you')).toHaveCount(0);
  await expect(primary.getByRole('link', {name: 'Transactions', exact: true})).toHaveText(
    'Transactions',
  );
  await expect(accountsLink(page, 'Accounts')).toBeVisible();
});

test("on a phone, the dock counts what is uncategorized and Home's balance flags a bank to reconnect and opens Accounts", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData({
    syncedAt: SYNCED,
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
    accounts: [{balance: '24300.00', transactions: toCategorize(3)}],
  });
  await page.goto('/');
  const dock = page.getByRole('navigation', {name: 'Primary'});
  await expect(dock.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
  const accounts = home(page).phoneBalance;
  await expect(accounts).toHaveAccessibleName(
    /^1 account · 5 Nov €24,300\.00 ?, a bank needs attention$/,
  );
  await expect(accounts.locator('i')).toBeVisible();
  await accounts.click();
  await expect(page).toHaveURL(/\/accounts/);
});
