import type {Locator} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {expect, test} from '../../fixtures';
import {recordPageMoves} from '../../utils/page-moves';
import {
  categoryPeriods,
  categorySpent,
  showTab,
  shownPeriod,
  spent,
  viewed,
} from '../../utils/trends';

const NOW = new Date('2026-10-01T12:00:00.000Z');
const LONG_MERCHANT = 'Long Merchant Name';

const TWO_MONTHS: TestBankDataRequest = {
  accounts: [
    {
      transactionsFetchedThrough: '2026-08-26',
      transactions: [
        {
          amount: '-80.00',
          bookingDate: '2026-07-10',
          counterpartyName: 'Example Market',
          category: 'GROCERIES',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        },
        {
          amount: '2000.00',
          bookingDate: '2026-07-24',
          counterpartyName: 'Example Employer',
          category: 'INCOME',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        },
        {
          amount: '-120.00',
          bookingDate: '2026-08-05',
          counterpartyName: 'Example Market',
          category: 'GROCERIES',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        },
        {
          amount: '-42.00',
          bookingDate: '2026-08-19',
          counterpartyName: LONG_MERCHANT,
          description: `Online card payment at ${LONG_MERCHANT}, a description as long as banks send`,
        },
        {
          amount: '2000.00',
          bookingDate: '2026-08-20',
          counterpartyName: 'Example Employer',
          category: 'INCOME',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        },
        {
          amount: '-4.00',
          bookingDate: '2026-08-24',
          counterpartyName: 'Example Cafe',
          category: 'EATING_OUT',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        },
      ],
    },
  ],
};

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page, bankData}) => {
  await bankData(TWO_MONTHS);
  await page.clock.setFixedTime(NOW);
});

test('a year’s spending adds up its transactions, and a category’s page opens a month from its bar', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const moves = await recordPageMoves(page);
  await page.goto('/trends?interval=year&period=2026-01-01');
  await expect(page.getByRole('region', {name: 'Spent in 2026'})).toContainText(
    'Spent so far, to 26 Aug€246.00',
  );

  const categories = page.getByRole('region', {name: 'By category'});
  await expect(categories.getByRole('listitem')).toHaveText([
    /^Groceries.*€200/,
    /^Uncategorized.*€42/,
    /^Eating out.*€4/,
  ]);
  await expect(
    categories.getByRole('listitem').nth(1).locator('svg.lucide-question-mark'),
  ).toHaveCount(1);
  await categories.getByRole('listitem').first().getByRole('link').click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?interval=year&period=2026-01-01');
  await expect(categorySpent(page).amount).toHaveText('€200.00');
  expect(await moves()).toEqual(['from the right']);
  const transactions = page.getByRole('region', {name: 'Transactions'});
  const all = new URL(
    (await transactions.getByRole('link', {name: 'Open in Transactions'}).getAttribute('href'))!,
    page.url(),
  ).searchParams;
  expect(JSON.parse(all.get('categories')!)).toEqual(['GROCERIES']);

  await categoryPeriods(page).getByRole('tab', {name: '12 months'}).click();
  const {bars, region} = categorySpent(page);
  const openMonth = region.getByRole('link', {name: 'Open August', exact: true});
  await bars.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(bars).toHaveAttribute(
    'aria-valuetext',
    'August 2026, some days missing, Spent €120.00',
  );
  await openMonth.click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?period=2026-08-01');
  await expect(categorySpent(page).amount).toHaveText('€120.00');
  await page.goBack();
  await expect(openMonth).toBeFocused();
  await page.goBack();
  await expect(categoryPeriods(page).getByRole('tab', {selected: true})).toHaveText('2026');
  expect(await moves()).toEqual([]);
  await page.getByRole('link', {name: 'Back to Trends'}).click();
  await expect(page).toHaveURL('/trends?interval=year&period=2026-01-01');
  await expect(shownPeriod(page, '2026')).toBeVisible();
  expect(await moves()).toEqual(['from the left']);
});

for (const how of ['keyboard', 'mouse', 'touch'] as const)
  test.describe(`by ${how}`, () => {
    test.use({hasTouch: how === 'touch'});

    test(`the pressed view keeps the focus, also after Back, by ${how}`, async ({page}) => {
      await page.goto('/trends?period=2026-08-01');
      const press = {
        keyboard: async (tab: Locator) => {
          await tab.focus();
          await page.keyboard.press('Enter');
        },
        mouse: (tab: Locator) => tab.click(),
        touch: (tab: Locator) => tab.tap(),
      }[how];
      const [spending, leftOver] = [showTab(page, 'Spending'), showTab(page, 'Left over')];
      await expect(spent(page).label).toBeVisible();
      await press(leftOver);
      await expect(viewed(page, 'left-over').amount).toBeVisible();
      await expect(leftOver).toBeFocused();
      await press(spending);
      await expect(spent(page).label).toBeVisible();
      await expect(spending).toBeFocused();
      await page.goBack();
      await expect(viewed(page, 'left-over').amount).toBeVisible();
      await expect(spending).toBeFocused();
    });
  });
