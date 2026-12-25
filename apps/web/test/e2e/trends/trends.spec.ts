import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {expect, test} from '../../fixtures';
import {boxOf, swipeDrawerDown} from '../../utils/layout';
import {leftOverFigure, showTab, shownPeriod, spent} from '../../utils/trends';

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

test('the Cash flow tab shows what came in, went out and was left over in a month', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/trends?period=2026-08-01');
  await showTab(page, 'Cash flow').click();
  await expect(page).toHaveURL('/trends?period=2026-08-01&tab=cash');

  await expect(page.getByRole('region', {name: 'Left over in August 2026 so far'})).toHaveText(
    'Left over so far+€1,834Your data ends on 26 Aug',
  );
  await expect(
    page
      .getByRole('region', {name: 'Left over each month'})
      .getByRole('link', {name: /^August 2026/}),
  ).toHaveAccessibleName(/: \+€1,834 left over, €2,000 in, €166 out$/);
  await page.reload();
  await expect(showTab(page, 'Cash flow')).toHaveAttribute('aria-selected', 'true');
  const moneyFlow = page.getByRole('region', {name: 'Where your money went', exact: true});
  await expect(moneyFlow).toContainText('Your data covers only part of August 2026.');
});

test('a year’s spending adds up its transactions, and a category’s page opens a month from its bar', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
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
    categories.getByRole('listitem').nth(1).locator('svg.lucide-circle-question-mark'),
  ).toHaveCount(1);
  await categories.getByRole('listitem').first().getByRole('link').click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?period=2026');
  const figures = page.getByRole('main').getByRole('definition');
  await expect(figures.first()).toHaveText('€200');
  const transactions = page.getByRole('region', {name: 'Transactions'});
  const all = new URL(
    (await transactions.getByRole('link', {name: 'Open in Transactions'}).getAttribute('href'))!,
    page.url(),
  ).searchParams;
  expect(JSON.parse(all.get('categories')!)).toEqual(['GROCERIES']);

  await page.getByRole('radio', {name: '12 months'}).click();
  const perMonth = page.getByRole('list', {name: /^Spent per month, .+ to October 2026$/});
  await expect(perMonth.getByRole('link', {name: 'August 2026 so far: €120'})).toBeVisible();
  const caption = await boxOf(perMonth.getByText('Aug', {exact: true}));
  await page.mouse.click(caption.x + caption.width / 2, caption.y + caption.height / 2);
  await expect(page).toHaveURL('/trends?period=2026-08-01');
  await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(page).toHaveURL('/trends?period=2026-07-01');
  await expect(shownPeriod(page, 'July 2026')).toBeVisible();
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await page.getByRole('main').getByRole('link', {name: 'Trends', exact: true}).click();
  await expect(page).toHaveURL('/trends?interval=year&period=2026-01-01');
  await expect(shownPeriod(page, '2026')).toBeVisible();
});

const closeByButton = (_page: Page, panel: Locator) =>
  panel.getByRole('button', {name: 'Close merchant'}).click();
async function closeBySwipe(page: Page, panel: Locator) {
  // Vaul: a drawer takes drags once it has been open half a second.
  await page.clock.setFixedTime(new Date(NOW.getTime() + 1000));
  await swipeDrawerDown(page, panel);
}

for (const {width, details, close} of [
  {width: 1440, details: 'complementary', close: closeByButton},
  {width: 900, details: 'dialog', close: closeByButton},
  {width: 390, details: 'dialog', close: closeBySwipe},
] as const)
  test(`at ${width}px a merchant opens over the period from a category, and closes back to it`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await page.goto('/trends/categories/UNCATEGORIZED?period=2026');
    await page
      .getByRole('region', {name: 'Top merchants'})
      .getByRole('button', {name: new RegExp(`^${LONG_MERCHANT}`)})
      .click();
    const panel = page.getByRole(details, {name: 'Merchant', exact: true});
    await expect(panel.getByRole('heading', {name: LONG_MERCHANT})).toBeVisible();
    await expect(page).toHaveURL(/\/trends\?interval=year&period=2026-01-01&merchant=k_[0-9a-f]+$/);
    await page.reload();
    await expect(panel.getByRole('heading', {name: LONG_MERCHANT})).toBeVisible();
    await close(page, panel);
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL('/trends?interval=year&period=2026-01-01');
  });

for (const how of ['keyboard', 'mouse', 'touch'] as const)
  test.describe(`by ${how}`, () => {
    test.use({hasTouch: how === 'touch'});

    test(`the pressed Spending or Cash flow tab keeps the focus, also after Back, by ${how}`, async ({
      page,
    }) => {
      await page.goto('/trends?period=2026-08-01');
      const press = {
        keyboard: async (tab: Locator) => {
          await tab.focus();
          await page.keyboard.press('Enter');
        },
        mouse: (tab: Locator) => tab.click(),
        touch: (tab: Locator) => tab.tap(),
      }[how];
      const [spending, cash] = [showTab(page, 'Spending'), showTab(page, 'Cash flow')];
      await expect(spent(page).label).toBeVisible();
      await press(cash);
      await expect(leftOverFigure(page)).toBeVisible();
      await expect(cash).toBeFocused();
      await press(spending);
      await expect(spent(page).label).toBeVisible();
      await expect(spending).toBeFocused();
      await page.goBack();
      await expect(leftOverFigure(page)).toBeVisible();
      await expect(spending).toBeFocused();
    });
  });
