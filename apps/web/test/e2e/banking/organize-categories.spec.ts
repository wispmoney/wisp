import type {Locator} from '@playwright/test';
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
  transactionsMenu,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {pastTheRetries} from '../../utils/clock';
import {animationsSettled, boxOf, placeSettled, scrollPlace} from '../../utils/layout';
import {filterChip} from '../../utils/transaction-filters';

test.use({serviceWorkers: 'block'});

const BREAKDOWN = `${API_URL}/bank-transactions/breakdown?**`;
const LAST_DAY_OF_NEXT_YEAR = `${new Date().getFullYear() + 1}-12-31`;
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
        paid(LAST_DAY_OF_NEXT_YEAR, '-25.00', 'Example Market', 'GROCERIES'),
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

test('Categories lists every category under its group, and each count is what its row opens, a tag’s too, next to a hidden account and a later date', async ({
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
  await expectAccessible(page);

  const {rows} = transactionList(page);
  for (const [name, count] of [
    ['Groceries', 5],
    ['Uncategorized', 2],
  ] as const) {
    await expect(sheet.row(name)).toHaveAccessibleName(`${name} ${count} transactions`);
    await sheet.row(name).click();
    await expect(sheet.root).toHaveCount(0);
    await expect(filterChip(page, name)).toBeVisible();
    await expect(rows).toHaveCount(count);
    await page.goBack();
    await expect(sheet.row(name)).toBeFocused();
  }
  await sheet.close.click();
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toHaveAccessibleName('Example trip 3 transactions');
  await sheet.row('Example trip').click();
  await expect(filterChip(page, 'Example trip')).toBeVisible();
  await expect(rows).toHaveCount(3);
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
    await sheet.rows.first().hover();
    await page.mouse.wheel(0, 9000);
    await expect(sheet.rows.last()).toBeInViewport({ratio: 1});
    await expect(income).toBeInViewport({ratio: 1});
    await placeSettled(income);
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

for (const {width, by, choose} of [
  {width: 390, by: 'a press', choose: (item: Locator) => item.click()},
  {width: 1280, by: 'a key', choose: (item: Locator) => item.press('Enter')},
])
  test(`at ${width}px, a sheet opened from the More menu by ${by} keeps the focus once the menu is gone`, async ({
    page,
    bankData,
  }) => {
    await bankData(someOfEach());
    await page.setViewportSize({width, height: 844});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    const menu = transactionsMenu(page);
    for (const [item, title] of [
      [menu.categories, 'Categories'],
      [menu.tags, 'Tags'],
    ] as const) {
      await menu.open();
      await choose(item);
      await expect(sheet.step(title)).toBeVisible();
      await expect(page.locator('[data-layer]')).toHaveCount(1);
      await animationsSettled(sheet.root);
      await page.keyboard.press('Tab');
      await expect(sheet.root.locator(':focus')).toHaveCount(1);
      await sheet.close.click();
      await expect(sheet.root).toHaveCount(0);
      await expect(transactionList(page).more).toBeFocused();
    }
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
  const drawings = await groceries.locator('svg').count();

  await page.unroute(BREAKDOWN);
  await errorReply(page, BREAKDOWN);
  await page.evaluate(() => localStorage.clear());
  await page.clock.install();
  await page.reload();
  await pastTheRetries(page, sheet.root.getByText("Couldn't count the transactions"));
  await expect(groceries).toHaveAccessibleName('Groceries');
  await expect(groceries.locator('svg')).toHaveCount(drawings);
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
  await details.update.click();
  await expect(details.category).toContainText('Travel');
  await details.tags.click();
  await details.option('Example trip').click();
  await details.button('Save tags').click();
  await expect(details.heading('Transaction')).toBeVisible();
  await details.close.click();
  await sheet.openCategories();
  await expect(sheet.row('Travel')).toHaveAccessibleName('Travel 1 transaction');
  await expect(sheet.row('Shopping')).toHaveAccessibleName('Shopping 0 transactions');
  await sheet.close.click();
  await expect(sheet.root).toHaveCount(0);
  await sheet.openTags();
  await expect(sheet.row('Example trip')).toHaveAccessibleName('Example trip 2 transactions');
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
