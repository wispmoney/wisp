import type {Page} from '@playwright/test';
import {
  BANK_TRANSACTION_CATEGORIES,
  type BankTransactionBulkCategoryUpdate,
  type BankTransactionCategory,
  type TestBankTransactionInput,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, settingsDialog, test} from '../../fixtures';
import {animationsSettled, boxOf, pastTheCover} from '../../utils/layout';

test.use({deviceScaleFactor: 1.25});

const rows = (count: number, row: Omit<TestBankTransactionInput, 'bookingDate'>, year: number) =>
  Array.from({length: count}, (_, index) => ({
    ...row,
    bookingDate: `${year}-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`,
  }));

async function categorize(page: Page, search: string, category: BankTransactionCategory) {
  const response = await page.request.patch(`${API_URL}/bank-transactions/bulk-category`, {
    data: {
      filter: {search},
      category,
      scope: 'SELECTED',
    } satisfies BankTransactionBulkCategoryUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
}

test('Categories lists every category under its group with the transactions the breakdown counts in it', async ({
  page,
  bankData,
}) => {
  const year = new Date().getFullYear() - 1;
  await bankData({
    accounts: [
      {
        transactions: [
          ...rows(41, {amount: '-29.27', description: 'Example Grocer'}, year - 1),
          ...rows(1240, {amount: '-0.32', description: 'Example Grocer'}, year),
          ...rows(12, {amount: '2500.00', description: 'Example Employer'}, year - 1),
          ...rows(1, {amount: '2500.00', description: 'Example Employer'}, year),
          ...rows(2, {amount: '-15.00', description: 'Example Shop'}, year - 1),
          ...rows(1, {amount: '-20.00', description: 'Example Unknown'}, year),
        ],
      },
    ],
  });
  await categorize(page, 'Example Grocer', 'GROCERIES');
  await categorize(page, 'Example Employer', 'INCOME');
  await categorize(page, 'Example Shop', 'SHOPPING');
  const breakdownRequest = page.waitForRequest((request) =>
    request.url().startsWith(`${API_URL}/bank-transactions/breakdown?`),
  );

  await page.goto('/settings/categories');
  const list = page.getByRole('region', {name: 'Transactions per category'});
  const count = (label: string) => list.getByRole('listitem').filter({hasText: label});

  await expect(count('Groceries')).toHaveText(/1,281$/);
  await expect(count('Income')).toHaveText(/13$/);
  await expect(count('Shopping')).toHaveText(/2$/);
  await expect(count('Education')).toHaveText(/0$/);
  await expect(list.getByRole('listitem').last()).toHaveText(/^Uncategorized\s*1$/);
  await expect(list.getByRole('listitem')).toHaveCount(BANK_TRANSACTION_CATEGORIES.length);
  await expect(list.getByRole('list')).toHaveCount(4);
  const group = (name: string) => list.getByRole('list', {name, exact: true}).getByRole('listitem');
  await expect(group('Categories').first()).toHaveText(/^Housing and utilities/);
  await expect(group('Categories').last()).toHaveText(/^Cash withdrawal/);
  const label = list.locator('p[aria-hidden]').filter({hasText: /^Money in$/});
  expect(await pastTheCover(label, list.getByRole('listitem'))).toEqual([]);
  await expect(group('Money in')).toHaveText([/^Income/, /^Refund/]);
  await expect(group('Transfers')).toHaveText([/^Transfer in/, /^Transfer out/]);
  await expect(group('Other')).toHaveText([/^Uncategorized/]);
  expect(
    await list
      .getByRole('list')
      .evaluateAll((lists) => lists.map((el) => el.getAttribute('aria-label'))),
  ).toEqual(['Categories', 'Money in', 'Transfers', 'Other']);
  await expect(list.getByText('Money in', {exact: true})).toBeVisible();
  const heading = page.getByRole('heading', {name: 'Transactions per category'});
  await animationsSettled(settingsDialog(page).root);
  const scroller = page
    .locator('[data-radix-scroll-area-viewport]')
    .filter({has: page.getByRole('list', {name: 'Money in'})})
    .last();
  const scrollTo = (top: number) =>
    scroller.evaluate((element, y) => {
      element.scrollTop = y;
    }, top);
  const pinned = Math.ceil((await boxOf(heading)).y - (await boxOf(scroller)).y);
  await scrollTo(pinned);
  await animationsSettled(page.locator('body'));
  const {x, y, height} = await boxOf(heading);
  const still = () => page.screenshot({clip: {x, y, width: 400, height}});
  const before = await still();
  for (const further of [1, 7.4, 33.3, 150.6]) {
    await scrollTo(pinned + further);
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(pinned);
    expect((await still()).equals(before), `pixels ${further}px past the pinned place`).toBe(true);
  }

  const params = new URL((await breakdownRequest).url()).searchParams;
  expect(Object.fromEntries(params)).toMatchObject({interval: 'year', by: 'allCategories'});
  expect(params.get('to')).toBe(params.get('asOf'));
  expect(Number(params.get('to')!.slice(0, 4)) - Number(params.get('from')!.slice(0, 4))).toBe(19);
});
