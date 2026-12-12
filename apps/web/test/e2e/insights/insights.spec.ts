import type {Page} from '@playwright/test';
import type {BankTransactionCashFlow, PeriodSpending} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {expect, test} from '../../fixtures';
import {boxOf, swipeDrawerDown} from '../../utils/layout';

const intervalResponse = (page: Page, path: string, interval = 'month') =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith(path) && url.searchParams.get('interval') === interval;
  });

test.describe('Insights over the seeded history', () => {
  // The seeded clock's 1 October is a local date, so the calendar is pinned too.
  test.use({storageState: VERIFIED_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  });

  test('the Cash flow tab shows what the API says came in, went out and was left over in a month', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const cashFlow = intervalResponse(page, '/bank-transactions/cash-flow');
    await page.goto('/insights?period=2026-09');
    const flow = (await (await cashFlow).json()) as BankTransactionCashFlow;
    const whole = (amount: number) =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: flow.baseCurrency ?? 'EUR',
        maximumFractionDigits: 0,
      }).format(Math.abs(amount));
    const september = flow.periods.find((period) => period.start === '2026-09-01')!;
    const [income, spending] = [Number(september.income), Number(september.spending)];
    const leftOver = `${income < spending ? '−' : '+'}${whole(income - spending)}`;

    await page.getByRole('radio', {name: 'Cash flow'}).click();
    await expect(page).toHaveURL('/insights?period=2026-09&tab=cash');
    await expect(page.getByTestId('left-over-figure')).toContainText(
      `Left over in September 2026${leftOver}`,
    );
    await expect(
      page
        .getByRole('region', {name: 'Left over each month'})
        .getByRole('link', {name: /^September 2026/}),
    ).toHaveAccessibleName(
      new RegExp(`: \\${leftOver} left over, \\${whole(income)} in, \\${whole(spending)} out$`),
    );
    await page.reload();
    await expect(page.getByRole('radio', {name: 'Cash flow'})).toBeChecked();
    await expect(
      page.getByRole('region', {name: 'Where the money went · September 2026'}),
    ).toContainText(`Went out ${whole(spending)}`);
  });

  test('a year’s spending equals what its transactions add up to, and a category’s page leads to its months and merchants', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const cashFlow = intervalResponse(page, '/bank-transactions/cash-flow');
    const spendingRead = intervalResponse(page, '/bank-transactions/period-spending', 'year');
    await page.goto('/insights?period=2026');
    const flow = (await (await cashFlow).json()) as BankTransactionCashFlow;
    const spending = (await (await spendingRead).json()) as PeriodSpending;
    const whole = (cents: number) =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: flow.baseCurrency ?? 'EUR',
        maximumFractionDigits: 0,
      }).format(cents / 100);
    const spent = flow.periods
      .filter((period) => period.start >= '2026-01' && period.start < '2026-11')
      .reduce((sum, period) => sum + Math.round(Number(period.spending) * 100), 0);
    const figure = page.getByTestId('spending-figure');
    await expect(figure).toContainText(`Spent in 2026, up to 26 Aug${whole(spent)}`);

    const categories = page.getByRole('region', {name: 'By category'});
    await expect(categories.getByRole('listitem')).toHaveCount(spending.categories.length);
    const [top] = spending.categories;
    await categories.getByRole('listitem').first().getByRole('link').click();
    await expect(page).toHaveURL(`/insights/categories/${top.category}?period=2026`);
    await expect(page.getByTestId('category-figure').first()).toHaveText(
      `Spent${whole(Math.round(Number(top.spending) * 100))}`,
    );
    const transactions = page.getByRole('region', {name: 'Transactions'});
    const all = new URL(
      (await transactions.getByRole('link', {name: 'Open in Transactions'}).getAttribute('href'))!,
      page.url(),
    ).searchParams;
    expect(JSON.parse(all.get('categories')!)).toEqual([top.category]);

    const perMonth = page.getByRole('list', {name: /^Spent per month, .+ 2026 to October 2026$/});
    await expect(perMonth.getByRole('link', {name: /^September 2026:/})).toBeVisible();
    const caption = await boxOf(perMonth.getByText('Sep', {exact: true}));
    await page.mouse.click(caption.x + caption.width / 2, caption.y + caption.height / 2);
    await expect(page).toHaveURL('/insights/months/2026-09?period=2026');
    await expect(page.getByRole('article', {name: 'September 2026'})).toBeVisible();
    const previous = page.getByRole('button', {name: 'Previous month'});
    const next = page.getByRole('button', {name: 'Next month'});
    await previous.click();
    await expect(page).toHaveURL('/insights/months/2026-08?period=2026');
    await expect(page.getByRole('article', {name: 'August 2026'})).toBeVisible();
    await expect(previous).toBeDisabled();
    await next.click();
    await next.click();
    await expect(page).toHaveURL('/insights/months/2026-10?period=2026');
    const october = page.getByRole('article', {name: 'October 2026'});
    await expect(october.getByRole('region', {name: 'The month'})).toContainText('Kept so far');
    await expect(next).toBeDisabled();
    await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
    await expect(page).toHaveURL('/insights?period=2026');
    await expect(figure).toContainText('Spent in 2026');

    // A link to a month over Home opens the month's page.
    await page.goto('/?month=2026-08');
    await expect(page).toHaveURL('/insights/months/2026-08');
    await expect(page.getByRole('article', {name: 'August 2026'})).toBeVisible();
  });

  for (const {width, details} of [
    {width: 1440, details: 'complementary'},
    {width: 900, details: 'dialog'},
    {width: 390, details: 'dialog'},
  ] as const)
    test(`at ${width}px a merchant opens over the period from a category, and closes back to it`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.goto('/insights/categories/UNCATEGORIZED?period=2026');
      const name = 'Long Merchant Name';
      await page
        .getByRole('region', {name: 'Top merchants'})
        .getByRole('button', {name: new RegExp(`^${name}`)})
        .click();
      const panel = page.getByRole(details, {name: 'Merchant'});
      await expect(panel.getByRole('heading', {name})).toBeVisible();
      await expect(page).toHaveURL(/\/insights\?period=2026&merchant=k_[0-9a-f]+$/);
      await page.reload();
      await expect(panel.getByRole('heading', {name})).toBeVisible();
      if (width === 390) {
        // The drawer takes drags once it has been open half a second, timed by the clock this spec holds still.
        await page.clock.setFixedTime(new Date(SEEDED_TRANSACTION_YEAR_NOW.getTime() + 1000));
        await swipeDrawerDown(page, panel);
      } else await panel.getByRole('button', {name: 'Close merchant'}).click();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL('/insights?period=2026');
    });
});
