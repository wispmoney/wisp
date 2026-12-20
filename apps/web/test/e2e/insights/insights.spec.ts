import type {Locator, Page} from '@playwright/test';
import type {BankTransactionCashFlow, PeriodSpending} from '@wisp/contracts';

import {
  MISSING_MONTH_USER_AUTH_FILE,
  VERIFIED_USER_AUTH_FILE,
} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {API_URL, expect, test} from '../../fixtures';
import {shownPeriod} from '../../utils/insights';
import {boxOf, swipeDrawerDown} from '../../utils/layout';
import {panelChart} from '../../utils/panel-chart';

const intervalResponse = (page: Page, path: string, interval = 'month') =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith(path) && url.searchParams.get('interval') === interval;
  });

test.describe('Insights over the seeded history', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  });

  test('the Cash flow tab shows what the API says came in, went out and was left over in a month', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/insights?period=2026-08');
    const cashFlow = intervalResponse(page, '/bank-transactions/cash-flow');
    await page.getByRole('radio', {name: 'Cash flow'}).click();
    await expect(page).toHaveURL('/insights?period=2026-08&tab=cash');
    const flow = (await (await cashFlow).json()) as BankTransactionCashFlow;
    const whole = (amount: number) =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: flow.baseCurrency ?? 'EUR',
        maximumFractionDigits: 0,
      }).format(Math.abs(amount));
    const august = flow.periods.find((period) => period.start === '2026-08-01')!;
    const [income, spending] = [Number(august.income), Number(august.spending)];
    const leftOver = `${income < spending ? '−' : '+'}${whole(income - spending)}`;

    await expect(page.getByTestId('left-over-figure')).toContainText(
      `Left over so far${leftOver}Your data ends on 26 Aug`,
    );
    await expect(
      page
        .getByRole('region', {name: 'Left over each month'})
        .getByRole('link', {name: /^August 2026/}),
    ).toHaveAccessibleName(
      new RegExp(`: \\${leftOver} left over, \\${whole(income)} in, \\${whole(spending)} out$`),
    );
    await page.reload();
    await expect(page.getByRole('radio', {name: 'Cash flow'})).toBeChecked();
    const moneyFlow = page.getByRole('region', {name: 'Where your money went', exact: true});
    await expect(moneyFlow).toContainText('Your data covers only part of August 2026.');
  });

  test('a year’s spending equals what its transactions add up to, and a category’s page opens a month from its bar', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const spendingRead = intervalResponse(page, '/bank-transactions/period-spending', 'year');
    await page.goto('/insights?period=2026');
    const answer = await spendingRead;
    const spending = (await answer.json()) as PeriodSpending;
    const asOf = new URL(answer.url()).searchParams.get('asOf');
    const flow = (await (
      await page.request.get(
        `${API_URL}/bank-transactions/cash-flow?interval=month&from=2026-01-01&to=${asOf}&asOf=${asOf}`,
      )
    ).json()) as BankTransactionCashFlow;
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
    await expect(figure).toContainText(`Spent so far, to 26 Aug${whole(spent)}`);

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

    await page.getByRole('radio', {name: '12 months'}).click();
    const perMonth = page.getByRole('list', {name: /^Spent per month, .+ to October 2026$/});
    await expect(perMonth.getByRole('link', {name: 'September 2026: no data'})).toBeVisible();
    const caption = await boxOf(perMonth.getByText('Sep', {exact: true}));
    await page.mouse.click(caption.x + caption.width / 2, caption.y + caption.height / 2);
    await expect(page).toHaveURL('/insights?period=2026-09');
    await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
    await page.getByRole('button', {name: 'Previous month'}).click();
    await expect(page).toHaveURL('/insights?period=2026-08');
    await expect(shownPeriod(page, 'August 2026')).toBeVisible();
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
    await expect(page).toHaveURL('/insights?period=2026');
    await expect(shownPeriod(page, '2026')).toBeVisible();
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
        // Vaul: a drawer takes drags once it has been open half a second.
        await page.clock.setFixedTime(new Date(SEEDED_TRANSACTION_YEAR_NOW.getTime() + 1000));
        await swipeDrawerDown(page, panel);
      } else await panel.getByRole('button', {name: 'Close merchant'}).click();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL('/insights?period=2026');
    });
});

test.describe('Insights over a seeded history with a month no account covers', () => {
  test.use({storageState: MISSING_MONTH_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  });

  test('the month says the data doesn’t cover it, and the merchant’s months mark it blank', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/insights?period=2026-07');
    await expect(page.getByRole('region', {name: 'No data for July 2026'})).toContainText(
      "Your data doesn't cover these days.",
    );

    await page.goto('/transactions');
    await page
      .getByTestId(/^bank-transaction-row-/)
      .first()
      .getByRole('button')
      .click();
    const july = (scope: Locator, name: RegExp) =>
      scope.getByRole('row').filter({hasText: name}).locator('th, td');
    const history = page.getByTestId('transaction-history');
    await expect(july(history.getByTestId('merchant-months'), /^July 2026/)).toHaveText([
      'July 2026',
      '—',
      '0 payments',
    ]);
    await page.getByTestId('merchant-link').click();
    const overTime = page.getByRole('region', {name: 'Spending over time'});
    await expect(july(overTime, /^Jul 2026/)).toHaveText(['Jul 2026', '—', '0']);
    const julyTick = panelChart(overTime).locator('.recharts-xAxis-tick-labels text', {
      hasText: 'Jul',
    });
    const chartBox = await boxOf(panelChart(overTime).locator('svg.recharts-surface'));
    const tickBox = await boxOf(julyTick);
    await page.mouse.move(tickBox.x + tickBox.width / 2, chartBox.y + chartBox.height / 2);
    await expect(overTime.getByTestId('chart-readout')).toHaveText('Jul 2026');
  });
});
