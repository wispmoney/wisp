import type {Locator} from '@playwright/test';

import {lateSavingsHome, paid} from '../../data/home-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {
  byCategory,
  byMerchant,
  categorySpent,
  chosenAddress,
  groupBy,
  showTab,
  spent,
  startMonthOn,
  viewed,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

const cents = (text: string) => Math.round(Number(text.replace(/[^\d.-]/g, '')) * 100);

async function sumOf(section: Locator) {
  const rows = section.getByRole('listitem');
  await expect(rows.first()).toBeVisible();
  return (await rows.allTextContents()).reduce(
    (sum, row) => sum + cents(/-?€[\d,.]+/.exec(row)![0]),
    0,
  );
}

const VIEW_OF = {Income: 'income', 'Left over': 'left-over', Balance: 'balance'} as const;

const homeData = () => {
  const [{accounts}] = lateSavingsHome();
  return {
    syncedAt: '2026-10-14T09:00:00.000Z',
    accounts: [
      accounts[0],
      {
        alias: 'Joint account',
        transactionsFetchedThrough: '2026-10-14',
        transactions: [
          paid('2026-03-01', '-10.00', 'Example Fees', 'SERVICES'),
          paid('2026-06-11', '-75.25', 'Example Market', 'GROCERIES'),
          paid('2026-09-27', '-12.40', 'Example Cafe', 'EATING_OUT'),
          paid('2026-10-06', '-99.99', 'Example Store', 'SHOPPING'),
          paid('2026-10-07', '20.00', 'Example Store', 'REFUND'),
        ],
      },
    ],
  };
};

for (const {kind, address, startDay = 1, all, one} of [
  {kind: 'a week', address: 'interval=week&period=2026-10-05', all: '€192.89', one: '€112.90'},
  {kind: 'a running month', address: '', all: '€1,189.08', one: '€1,109.09'},
  {
    kind: 'a month from the 25th',
    address: 'period=2026-09-25',
    startDay: 25,
    all: '€1,201.48',
    one: '€1,109.09',
  },
  {
    kind: 'a quarter',
    address: 'interval=quarter&period=2026-07-01',
    all: '€3,549.80',
    one: '€3,537.40',
  },
  {
    kind: 'a year',
    address: 'interval=year&period=2026-01-01',
    all: '€8,387.28',
    one: '€8,209.64',
  },
  {
    kind: 'own days',
    address: 'interval=custom&period=2026-06-10&to=2026-06-20',
    all: '€209.90',
    one: '€134.65',
  },
])
  test(`in ${kind}, the total, the line, categories, merchants and transactions add up to one amount, and a category’s page to its row, for all accounts and one`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData(homeData());
    const current = bankAccounts[0].id;
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
    await startMonthOn(page, startDay);
    for (const [ids, expected] of [
      [undefined, all],
      [[current], one],
    ] as const) {
      await page.goto(
        `/trends?${[address, ids && chosenAddress([...ids])].filter(Boolean).join('&')}`,
      );
      const {amount, chart} = spent(page);
      await expect(amount).toContainText('€');
      const total = (await amount.textContent())!;
      expect(total).toBe(expected);
      await expect(chart).toHaveAttribute('aria-valuetext', new RegExp(`, ${total} spent`));
      expect(await sumOf(byCategory(page))).toBe(cents(total));
      await groupBy(page, 'Merchant').click();
      expect(await sumOf(byMerchant(page))).toBe(cents(total));
      await amount.click();
      await expect(transactionList(page).summary).toContainText(`Spent ${total}`);
      const listed = new URL(page.url()).searchParams.get('bankAccountIds');
      expect(listed && (JSON.parse(listed) as string[])).toEqual(ids ?? null);

      await page.goBack();
      await groupBy(page, 'Category').click();
      const largest = byCategory(page).getByRole('listitem').first();
      const share = /€[\d,.]+/.exec((await largest.textContent())!)![0];
      await largest.getByRole('link').click();
      await expect(categorySpent(page).amount).toHaveText(share);
      await page.getByRole('link', {name: 'Open in Transactions'}).click();
      await expect(transactionList(page).summary).toContainText(`Spent ${share}`);
    }
  });

for (const {kind, address, startDay = 1} of [
  {kind: 'a finished month', address: 'period=2026-09-01'},
  {kind: 'a month from the 25th', address: 'period=2026-08-25', startDay: 25},
  {kind: 'a quarter', address: 'interval=quarter&period=2026-07-01'},
  {kind: 'own days over two years', address: 'interval=custom&period=2025-12-01&to=2026-09-30'},
])
  test(`in ${kind}, income minus spending is what is left over, the sources add up to income and the accounts to the balance`, async ({
    page,
    bankData,
  }) => {
    await bankData(homeData());
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
    await startMonthOn(page, startDay);
    await page.goto(`/trends?${address}`);
    await expect(spent(page).amount).toContainText('€');
    const spending = cents((await spent(page).amount.textContent())!);

    const read = async (tab: 'Income' | 'Left over' | 'Balance', says: string) => {
      const {amount, chart} = viewed(page, VIEW_OF[tab]);
      await showTab(page, tab).click();
      await expect(amount).toBeVisible();
      const total = (await amount.textContent())!;
      await expect(chart).toHaveAttribute(
        'aria-valuetext',
        new RegExp(says.replace('{total}', total.replace('.', '\\.'))),
      );
      return cents(total);
    };
    const income = await read('Income', ', {total} came in');
    expect(await sumOf(page.getByRole('region', {name: 'From whom'}))).toBe(income);
    expect(await read('Left over', ', {total} left over')).toBe(income - spending);
    const balance = await read('Balance', ', balance {total}');
    expect(await sumOf(page.getByRole('region', {name: 'By account'}))).toBe(balance);
  });
