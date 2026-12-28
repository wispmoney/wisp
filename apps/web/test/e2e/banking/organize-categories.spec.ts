import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  expect,
  organizeSheet,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {animationsSettled, boxOf, scrollPlace, wheelIntoView} from '../../utils/layout';
import {filterChip} from '../../utils/transaction-filters';

test.use({serviceWorkers: 'block'});

const BREAKDOWN = `${API_URL}/bank-transactions/breakdown?**`;
const TRIP = [{name: 'Example trip', color: 'teal' as const}];

const someOfEach = (): TestBankDataRequest => ({
  accounts: [
    {
      name: 'Everyday account',
      iban: 'NL91ABNA0417164300',
      transactions: [
        {...paid('2024-02-03', '-20.00', 'Example Market', 'GROCERIES'), tags: TRIP},
        paid('2025-05-04', '-21.00', 'Example Market', 'GROCERIES'),
        paid('2026-10-05', '-22.00', 'Example Market', 'GROCERIES'),
        {...paid('2026-10-06', '-23.00', 'Example Store', 'SHOPPING'), tags: TRIP},
        paid('2026-10-07', '2400.00', 'Example Employer', 'INCOME'),
        paid('2026-10-08', '-24.00', 'Example Unknown', 'NEEDS_REVIEW'),
      ],
    },
    {
      name: 'Old account',
      iban: 'DE89370400440532013000',
      hidden: true,
      transactions: [
        {...paid('2026-10-05', '-30.00', 'Example Corner Shop', 'GROCERIES'), tags: TRIP},
        paid('2026-10-06', '-31.00', 'Example Stall', 'NEEDS_REVIEW'),
      ],
    },
  ],
});

async function countOf(page: Page, name: string) {
  const words = await organizeSheet(page).row(name).innerText();
  return Number(/\d+/.exec(words)?.[0]);
}

test('Categories lists every category under its group, and each count is what its row opens, a tag’s too, next to a hidden account', async ({
  page,
  bankData,
}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openCategories();
  await expect(sheet.root).toContainText('All dates, all accounts');
  await expect(sheet.group('Spending').first()).toHaveText(/^Housing and utilities/);
  await expect(sheet.group('Money in')).toHaveText([/^Income/, /^Refund/]);
  await expect(sheet.group('Transfers')).toHaveText([/^Transfer in/, /^Transfer out/]);
  await expect(sheet.group('Other')).toHaveText([/^Uncategorized/]);
  await expect(sheet.row('Education')).toHaveAccessibleName('Education 0 transactions');

  const {rows} = transactionList(page);
  for (const name of ['Groceries', 'Uncategorized', 'Income']) {
    const count = await countOf(page, name);
    await sheet.row(name).click();
    await expect(sheet.root).toHaveCount(0);
    await expect(filterChip(page, name)).toBeVisible();
    await expect(rows).toHaveCount(count);
    await page.goBack();
    await expect(sheet.row(name)).toBeFocused();
  }
  await sheet.close.click();
  await sheet.openTags();
  const tagged = await countOf(page, 'Example trip');
  await sheet.row('Example trip').click();
  await expect(filterChip(page, 'Example trip')).toBeVisible();
  await expect(rows).toHaveCount(tagged);
});

for (const viewport of [
  {width: 390, height: 844},
  {width: 1280, height: 720},
])
  test(`at ${viewport.width}px, Back from a category returns to its row at the same place, and closing returns to the filters from before`, async ({
    page,
    bankData,
  }) => {
    await bankData(someOfEach());
    await page.setViewportSize(viewport);
    await page.goto('/transactions?search=Example');
    const sheet = organizeSheet(page);
    await sheet.openCategories();
    const income = sheet.row('Income');
    await expect(income).toHaveAccessibleName('Income 1 transaction');
    await animationsSettled(sheet.root);
    await wheelIntoView(page, income);
    const {scrolled} = await scrollPlace(income);
    expect(scrolled).toBeGreaterThan(0);
    await income.click();
    await expect(page).toHaveURL(/\/transactions\?categories=/);
    await expect(transactionList(page).rows).toHaveCount(1);

    await page.goBack();
    await expect(income).toBeFocused();
    await expect.poll(async () => (await scrollPlace(income)).scrolled).toBe(scrolled);
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
    await expect(transactionList(page).more).toBeFocused();
    await page.goForward();
    await expect(sheet.step('Categories')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
  });

test('the rows stand still while the transactions are counted, open without a count when that fails, and Try again counts them', async ({
  page,
  bankData,
}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  await expect(transactionList(page).rows.first()).toBeVisible();
  const release = await holdRequests(page, BREAKDOWN);
  const sheet = organizeSheet(page);
  const groceries = sheet.root.getByRole('link', {name: /^Groceries/});
  let counting;
  try {
    await sheet.openCategories();
    await animationsSettled(sheet.root);
    await expect(sheet.root.getByRole('status').filter({hasText: 'Counting'})).toHaveCount(1);
    counting = await boxOf(groceries);
  } finally {
    release();
  }
  await expect(groceries).toHaveAccessibleName(/^Groceries \d+ transactions$/);
  expect(await boxOf(groceries)).toEqual(counting);

  await page.unroute(BREAKDOWN);
  await errorReply(page, BREAKDOWN);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(sheet.root).toContainText("Couldn't count the transactions", {timeout: 9000});
  await expect(groceries).toHaveAccessibleName('Groceries');
  await page.unroute(BREAKDOWN);
  await sheet.root.getByRole('button', {name: 'Try again'}).click();
  await expect(groceries).toHaveAccessibleName(/^Groceries \d+ transactions$/);
  await groceries.click();
  await expect(filterChip(page, 'Groceries')).toBeVisible();
});

test('the counts follow a changed category and a changed tag', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openCategories();
  await expect(sheet.row('Travel')).toHaveAccessibleName('Travel 0 transactions');
  await sheet.close.click();
  await expect(sheet.root).toHaveCount(0);

  await transactionRow(page, 'Example Store').open.click();
  const details = transactionDetails(page);
  await details.category.click();
  await details.option('Travel').click();
  await expect(details.category).toContainText('Travel');
  await details.tags.click();
  await details.option('Example trip').click();
  await details.close.click();
  await sheet.openCategories();
  await expect(sheet.row('Travel')).toHaveAccessibleName('Travel 1 transaction');
  await expect(sheet.row('Shopping')).toHaveAccessibleName('Shopping 0 transactions');
  await sheet.close.click();
  await expect(sheet.root).toHaveCount(0);
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toHaveAccessibleName(/^Example trip [12] transactions?$/);
});

test('offline, the lists stay and a change says why it is off', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openCategories();
  await expect(sheet.row('Income')).toBeVisible();
  await page.context().setOffline(true);
  await expect(sheet.row('Income')).toBeVisible();
  await sheet.close.click();
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toBeVisible();
  await sheet.edit('Example trip').click();
  await expect(sheet.step('Edit tag')).toBeVisible();
  await expect(sheet.commit).toBeDisabled();
  await expect(sheet.commit).toHaveAccessibleName(/^Offline\s· Connect to save$/);
});
