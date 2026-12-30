import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../../data/home-bank-data.data';
import {accountsPage, expect, home, sidebar, test, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {chosenAddress} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 900}});

const SPENDING = `cashFlows=${encodeURIComponent('["SPENDING"]')}`;
type Case = {
  choice: string;
  from: (account: string) => string;
  to: (account: string) => string;
  next?: 'Accounts' | 'Trends';
  choose: (page: Page) => Promise<void>;
};
const CASES: Case[] = [
  {
    choice: "a category's period",
    from: (account) => `/trends/categories/GROCERIES?${chosenAddress([account])}`,
    to: (account) => `/trends/categories/GROCERIES?${chosenAddress([account])}&span=6m`,
    choose: (page) => page.getByRole('tab', {name: '6 months'}).click(),
  },
  {
    choice: "Home's period",
    from: (account) => `/?${chosenAddress([account])}`,
    to: (account) => `/?${chosenAddress([account])}&period=2026-09-01`,
    choose: (page) => home(page).previousPeriod.click(),
  },
  {
    choice: 'a filter on Transactions',
    from: () => `/transactions?${SPENDING}&search=Example`,
    to: () => '/transactions?search=Example',
    choose: (page) =>
      transactionList(page)
        .chips.getByRole('button', {name: /^Remove /})
        .click(),
  },
  {
    choice: 'all recurring payments on Upcoming',
    from: () => '/upcoming?kind=income',
    to: () => '/upcoming?kind=income&view=all',
    choose: (page) => page.getByRole('button', {name: 'All recurring', exact: true}).click(),
  },
  {
    choice: 'the range of the balance on Accounts',
    from: (account) => `/accounts?accountId=${account}`,
    to: (account) => `/accounts?accountId=${account}&range=all`,
    next: 'Trends',
    choose: (page) => {
      const {total, balanceRange} = accountsPage(page);
      return balanceRange(total).getByText('All', {exact: true}).click();
    },
  },
];

for (const {choice, from, to, next = 'Accounts', choose} of CASES)
  test(`while a slow next page loads, choosing ${choice} keeps the rest of the address of the page shown`, async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(OCTOBER_NOW);
    const [current] = await Promise.all(lateSavingsHome().map((bank) => bankData(bank)));
    const account = current.bankAccounts[0].id;
    await page.goto(from(account));
    await expect(page.getByRole('main')).toContainText('€');
    const release = await holdRequests(page, `**/assets/${next.toLowerCase()}-*.js`);
    try {
      await sidebar(page).link(next).click();
      await expect(page).toHaveURL(`/${next.toLowerCase()}`);
      await choose(page);
      await expect(page).toHaveURL(to(account));
    } finally {
      release();
    }
  });

test('two filters removed on Transactions in one moment are both gone', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  for (const bank of lateSavingsHome()) await bankData(bank);
  const eatingOut = encodeURIComponent('["EATING_OUT"]');
  await page.goto(`/transactions?${SPENDING}&categories=${eatingOut}&search=Example`);
  const {chips} = transactionList(page);
  await expect(chips).toHaveCount(2);
  await chips
    .getByRole('button', {name: /^Remove /})
    .evaluateAll((buttons) => buttons.forEach((button) => (button as HTMLElement).click()));
  await expect(chips).toHaveCount(0);
  await expect(page).toHaveURL('/transactions?search=Example');
});
