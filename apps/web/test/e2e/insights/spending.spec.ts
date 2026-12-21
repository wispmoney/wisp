import type {Page} from '@playwright/test';
import type {ErrorResponse} from '@wisp/contracts';

import {
  HOME_NOW,
  cashFlowBankData,
  cashFlowRows,
  paid,
  startingOn,
} from '../../data/home-bank-data.data';
import {withRows, withTripInMarch} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  errorReply,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {
  byCategory,
  byMerchant,
  byTag,
  categoryFigures,
  centreOf,
  choosePeriod,
  compareWith,
  spentFigure as figure,
  groupBy,
  listedDates,
  openInsights,
  pickComparison,
  categoryRows as rows,
  shownPeriod,
} from '../../utils/insights';
import {boxOf, expectLoaded} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

const donut = (page: Page) => byCategory(page).getByRole('group', {name: 'Share by category'});
const centre = (page: Page) => centreOf(byCategory(page));

test('stepping back month by month puts each month in the address with its spending and categories', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, cashFlowBankData(), '/insights');

  await expect(page.getByRole('radio', {name: 'Spending'})).toBeChecked();
  await expect(figure(page)).toHaveText('Spent so far, to 5 Nov€1,200About the same as usual');
  await expect(page.getByRole('button', {name: 'Next month'})).toBeDisabled();

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  await expect(figure(page)).toHaveText('Spent€2,000About the same as usual');
  for (let step = 0; step < 7; step++) await previous.click();
  await expect(page).toHaveURL('/insights?period=2026-03');
  await expect(figure(page)).toHaveText('Spent€3,500€1,500 more than usual');
  await expect(rows(page)).toHaveText([
    'Travel43%€1,500New',
    'Housing and utilities34%€1,200',
    'Groceries14%€500',
    'Shopping6%€200',
    'Transportation2%€60',
    'Entertainment1%€30',
    'Health and fitness<1%€10',
  ]);
});

test('the next month, a changed comparison and an opened category each stay in the address, and Back returns through them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, cashFlowBankData(), '/insights?period=2026-03');

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(page).toHaveURL('/insights?period=2026-04');
  await pickComparison(page, 'Previous month');
  await expect(page).toHaveURL('/insights?period=2026-04&compare=previous');
  await expect(figure(page)).toHaveText('Spent€2,000€1,500 less than March');
  await pickComparison(page, 'Same month last year');
  await expect(page).toHaveURL('/insights?period=2026-04&compare=lastYear');
  await expect(figure(page)).toHaveText('Spent€2,000About the same as April 2025');

  await rows(page).filter({hasText: 'Groceries'}).getByRole('link').click();
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-04&compare=lastYear');
  await expect(
    page.getByRole('radiogroup', {name: 'Period'}).getByRole('radio', {name: 'April 2026'}),
  ).toBeChecked();
  await expect(categoryFigures(page).first()).toHaveText('Spent€500');

  await page.goBack();
  await expect(figure(page)).toHaveText('Spent€2,000About the same as April 2025');
  await page.goBack();
  await expect(page).toHaveURL('/insights?period=2026-04&compare=previous');
  await expect(compareWith(page)).toHaveText('March');
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL('/insights?period=2026-03');
  await expect(figure(page)).toContainText('€1,500 more than usual');
});

const MANY = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  EATING_OUT: 100,
  TRANSPORTATION: 60,
  ENTERTAINMENT: 30,
  HEALTH: 25,
  PERSONAL_CARE: 15,
  GIFTS_AND_DONATIONS: 10,
};
const manyCategories = (month: string) => {
  if (month === '2026-11') return {HOUSING_AND_UTILITIES: 1200};
  return month === '2026-10'
    ? {...MANY, HOUSING_AND_UTILITIES: 1300, GROCERIES: 800, PERSONAL_CARE: 23, REFUND: -40}
    : {...MANY};
};

test('the donut shows the biggest change at rest, and a slice shows itself on the way to the page its row opens', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(
    page,
    bankData,
    cashFlowBankData({spending: manyCategories}),
    '/insights?period=2026-10',
  );

  await expect(centre(page)).toHaveText('Biggest changeGroceries+€300');
  await expect(rows(page)).toHaveCount(10);
  await expect(rows(page).first()).toHaveText('Housing and utilities51%€1,300');
  await expect(rows(page).nth(1)).toHaveText('Groceries31%€800+€300');
  await expect(rows(page).filter({hasText: 'Personal care'})).toHaveText('Personal care1%€23');
  await expect(rows(page).last()).toHaveText('Refund−€40');
  await expect(donut(page).getByRole('link')).toHaveCount(7);
  const rest = donut(page).getByRole('img');
  await expect(rest).toHaveAccessibleName('2 other categories, €33, 1%');

  const groceries = donut(page).getByRole('link', {name: 'Groceries, €800, 31%'});
  await groceries.focus();
  await expect(centre(page)).toHaveText('Groceries€80031%');
  await rest.focus();
  await expect(centre(page)).toHaveText('2 other categories€331%');
  await rows(page).filter({hasText: 'Shopping'}).hover();
  await expect(centre(page)).toHaveText('Shopping€2008%');
  await page.getByRole('heading', {name: 'Insights'}).hover();
  await expect(centre(page)).toHaveText('Biggest changeGroceries+€300');

  await groceries.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-10');
  await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  const box = await boxOf(donut(page));
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height * 0.5);
  await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
});

test('a category with nothing spent is in no list, and the donut names it when it changed most', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({
    spending: (month) =>
      month === '2026-10'
        ? {HOUSING_AND_UTILITIES: 1200, SHOPPING: 290}
        : {HOUSING_AND_UTILITIES: 1200, SHOPPING: 200, GROCERIES: 500},
  });
  await openInsights(page, bankData, data, '/insights?period=2026-10');

  await expect(centre(page)).toHaveText('Biggest changeGroceries−€500');
  await expect(page.getByText('Biggest change: Groceries, −€500')).toHaveCount(1);
  await expect(rows(page)).toHaveText([/^Housing and utilities/, /^Shopping/]);
});

test('a month whose data stops early counts the same days on a category’s page', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({
    through: '2026-10-20',
    spending: (month) =>
      month === '2026-10' ? {HOUSING_AND_UTILITIES: 1200, GROCERIES: 30} : {GROCERIES: 500},
  });
  await openInsights(
    page,
    bankData,
    withRows(data, paid('2026-10-25', '-10.00', 'Example Market', 'GROCERIES')),
    '/insights?period=2026-10',
  );
  const row = rows(page).filter({hasText: 'Groceries'});
  await expect(row).toContainText('€30');

  expect(await listedDates(page, () => row.getByRole('link').click())).toEqual([
    '2026-10-01',
    '2026-10-20',
  ]);
  await expect(categoryFigures(page).first()).toHaveText('Spent€30');
});

test('a category’s page shows no total while the days its period counts are unknown, and says when there are none', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData({through: '2026-09-20'}));
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  await rateLimited(page, '**/bank-transactions/period-spending?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/insights/categories/GROCERIES?period=2026-10');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText("Couldn't load this category");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
  await expect(categoryFigures(page)).toHaveCount(0);

  failing = false;
  await main.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByRole('region', {name: 'No data for October 2026 yet'})).toContainText(
    'Your data ends on 20 September 2026.',
  );
  await expect(categoryFigures(page)).toHaveCount(0);
  await page.getByRole('radio', {name: '12 months'}).click();
  await expect(categoryFigures(page).first()).toContainText('€');
});

test('files imported without a balance keep every month and year of their transactions', async ({
  page,
  bankData,
}) => {
  const {accounts} = cashFlowBankData();
  const data = {
    statementFiles: true,
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: accounts.map(({balance: _balance, ...account}) => account),
  };
  await openInsights(page, bankData, data, '/insights?period=2025-01');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/insights?period=2024-12');
  await expect(previous).toBeDisabled();

  await page.goto('/insights/categories/GROCERIES?period=2025');
  await expect(page.getByRole('radio', {name: '2025'})).toBeChecked();
  await expect(categoryFigures(page)).toHaveText(['Spent€6,000', 'Average month€500']);
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}});

  test('the first tap on a slice shows it and the second opens it', async ({page, bankData}) => {
    await openInsights(page, bankData, cashFlowBankData(), '/insights?period=2026-10');
    const box = await boxOf(donut(page));
    const tap = () => page.touchscreen.tap(box.x + box.width * 0.92, box.y + box.height * 0.5);
    await tap();
    await expect(centre(page)).toHaveText('Housing and utilities€1,20060%');
    await expect(page).toHaveURL('/insights?period=2026-10');
    await tap();
    await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
  });
});

test('a year adds up its months, compares through the same day, and opens its categories for the year', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(
    page,
    bankData,
    cashFlowBankData(),
    '/insights?period=2025-08&compare=lastYear',
  );

  await expect(figure(page)).toHaveText(
    'Spent€2,000Not enough history to compare with August 2024',
  );
  await expect(rows(page).first()).toHaveText('Housing and utilities60%€1,200');

  await choosePeriod(page, 'August 2025', 'All of 2025');
  await expect(page).toHaveURL('/insights?period=2025&compare=lastYear');
  await expect(compareWith(page)).toHaveText('usual');
  await page.getByRole('button', {name: 'Next year'}).click();
  await expect(page).toHaveURL('/insights?period=2026&compare=lastYear');
  await expect(figure(page)).toHaveText(
    'Spent so far, to 5 Nov€22,700Not enough history to compare with usual',
  );
  await compareWith(page).click();
  await expect(page.getByRole('menuitemradio')).toHaveText(['Usual year', 'Previous year']);
  await page.getByRole('menuitemradio', {name: 'Previous year'}).click();
  await expect(figure(page)).toHaveText('Spent so far, to 5 Nov€22,700€1,500 more than 2025');
  await rows(page).filter({hasText: 'Travel'}).getByRole('link').click();
  await expect(page).toHaveURL('/insights/categories/TRAVEL?period=2026&compare=previous');
  await expect(categoryFigures(page)).toHaveText(['Spent€1,500', 'Average month€150']);
  await page.goBack();

  await shownPeriod(page, '2026').click();
  const choice = page.getByRole('dialog', {name: 'Choose a month or year'});
  await expect(choice.getByRole('radio', {name: 'December 2026'})).toBeDisabled();
  await expect(choice.getByRole('button', {name: 'Next year'})).toBeDisabled();
  await choice.getByRole('button', {name: 'Previous year'}).click();
  await choice.getByRole('button', {name: 'Previous year'}).click();
  await expect(choice.getByRole('radio', {name: 'November 2024'})).toBeDisabled();
  await expect(choice.getByRole('button', {name: 'Previous year'})).toBeDisabled();
  await choice.getByRole('radio', {name: 'December 2024'}).click();
  await expect(choice).toHaveCount(0);
  await expect(page).toHaveURL('/insights?period=2024-12&compare=previous');
  await expect(shownPeriod(page, 'December 2024')).toBeVisible();
});

test('in a short window the choice of periods scrolls to the whole year', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1280, height: 280});
  await openInsights(page, bankData, cashFlowBankData(), '/insights?period=2026-09');
  await shownPeriod(page, 'September 2026').click();
  const choice = page.getByRole('dialog', {name: 'Choose a month or year'});
  const year = choice.getByRole('radio', {name: 'All of 2026'});
  await expect(year).not.toBeInViewport({ratio: 1});
  await choice.hover();
  await page.mouse.wheel(0, 400);
  await expect(year).toBeInViewport({ratio: 1});
  await year.click();
  await expect(page).toHaveURL('/insights?period=2026');
});

test('a period before the data says when the data starts', async ({page, bankData}) => {
  await openInsights(page, bankData, cashFlowBankData(), '/insights?period=2024-11');
  await expect(page.getByRole('region', {name: 'No data for November 2024'})).toContainText(
    'Your data starts on 1 December 2024.',
  );
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
  await expect(byCategory(page)).toHaveCount(0);
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'December 2024')).toBeVisible();
  await expect(figure(page)).toContainText('€');
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
});

test('a period after the data or in a gap between accounts says the data doesn’t cover it', async ({
  page,
  bankData,
}) => {
  const rows = cashFlowRows({through: '2026-10-28'});
  await bankData({
    syncedAt: '2026-10-28T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-07-31',
        transactions: rows.filter(({bookingDate}) => bookingDate! < '2026-08-01'),
      },
      {transactionsFetchedThrough: '2026-10-28', transactions: startingOn('2026-09-02', rows)},
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/insights');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data ends on 28 October 2026.',
  );
  await page.goto('/insights?period=2026-08');
  await expect(page.getByRole('region', {name: 'No data for August 2026'})).toContainText(
    "Your data doesn't cover these days.",
  );
});

for (const {address, opens, shows} of [
  {
    address: '/insights/months/2026-03',
    opens: '/insights?period=2026-03',
    shows: 'March 2026',
  },
  {
    address: '/insights/months/2026-03?period=2026&compare=previous',
    opens: '/insights?period=2026-03&compare=previous',
    shows: 'March 2026',
  },
  {address: '/insights/months/2026-13', opens: '/insights', shows: 'November 2026'},
  {address: '/insights?month=2026-03', opens: '/insights?period=2026-03', shows: 'March 2026'},
  {address: '/?month=2026-03', opens: '/insights?period=2026-03', shows: 'March 2026'},
])
  test(`the old address ${address} opens Insights on ${shows}`, async ({page, bankData}) => {
    await openInsights(page, bankData, cashFlowBankData(), address);
    await expect(page).toHaveURL(opens);
    await expect(shownPeriod(page, shows)).toBeVisible();
    await expect(page.getByRole('region', {name: `Spent in ${shows}`})).toContainText('€');
  });

for (const {address, shows} of [
  {address: '?period=month', shows: 'November 2026'},
  {address: '?period=6m', shows: 'November 2026'},
  {address: '?period=12m&view=table', shows: 'November 2026'},
  {address: '?period=all&merchants=all', shows: 'November 2026'},
  {address: '?period=2027-02', shows: 'November 2026'},
  {address: '?period=2025', shows: '2025'},
])
  test(`the address ${address} opens ${shows}`, async ({page, bankData}) => {
    await openInsights(page, bankData, cashFlowBankData(), `/insights${address}`);
    await expect(shownPeriod(page, shows)).toBeVisible();
    await expect(page.getByRole('region', {name: `Spent in ${shows}`})).toContainText('€');
    await expect(rows(page).first()).toContainText('Housing and utilities');
  });

for (const {width, period} of [
  {width: 1440, period: '12m'},
  {width: 390, period: '12m'},
  {width: 1440, period: '2026-03'},
])
  test(`at ${width}px nothing above a category’s lists moves while its ${period} page loads`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankData(cashFlowBankData());
    await page.clock.setFixedTime(HOME_NOW);
    const transactions = page.getByRole('region', {name: 'Transactions'});
    const places = async () => {
      const boxes = await Promise.all([
        boxOf(page.getByRole('radiogroup', {name: 'Period'})),
        boxOf(page.getByRole('region', {name: 'Spending'})),
        boxOf(transactions),
      ]);
      return boxes.map(({y}) => Math.round(y));
    };
    const release = await holdRequests(
      page,
      /\/bank-transactions(\/(period-spending|cash-flow|balance-trend|breakdown))?\?/,
    );
    try {
      await page.goto(`/insights/categories/GROCERIES?period=${period}`);
      await expect(page.getByRole('region', {name: 'Spending'})).toHaveAttribute(
        'aria-busy',
        'true',
      );
      const loading = await places();
      release();
      await expect(transactions.getByRole('listitem').first()).toBeVisible();
      await expectLoaded(page);
      expect(await places()).toEqual(loading);
    } finally {
      release();
    }
  });

test('spending that fails to load leaves the controls, merchants and tags, and Try again fills it in', async ({
  page,
  bankData,
}) => {
  await bankData(withTripInMarch());
  await page.clock.setFixedTime(HOME_NOW);
  let failing = true;
  await rateLimited(page, '**/bank-transactions/period-spending?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/insights?period=2026-10');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spending");
  expect(await countAfterToasts(page, page.getByText("Couldn't load your spending"))).toBe(1);
  await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
  await expect(rows(page)).toHaveCount(0);
  await groupBy(page, 'Merchant').click();
  await expect(byMerchant(page)).toContainText('Example Landlord');
  await groupBy(page, 'Tag').click();
  await expect(byTag(page)).toContainText('No tagged spending in this period.');
  await groupBy(page, 'Category').click();
  failing = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(figure(page)).toContainText('€2,000');
});

test('a category whose spending is rate-limited while its history fails says how long to wait', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  let serverErrors = 0;
  const releaseBreakdown = await holdRequests(page, '**/bank-transactions/breakdown?**', {
    then: (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
  });
  page.on('request', (request) => {
    if (request.url().includes('/bank-transactions/cash-flow?') && ++serverErrors === 4)
      releaseBreakdown();
  });
  await errorReply(page, '**/bank-transactions/cash-flow?**', {
    body: {statusCode: 500, message: 'Synthetic server error'},
  });
  await page.goto('/insights/categories/GROCERIES');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    "Couldn't load this categoryToo many requests for now. Try again in about 30 seconds.",
    {timeout: 15_000},
  );
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
});

test('an address that groups by tag opens categories for an owner without tags', async ({
  page,
  bankData,
}) => {
  await openInsights(page, bankData, cashFlowBankData(), '/insights?by=tag');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await expect(groupBy(page, 'Category')).toBeChecked();
  await expect(groupBy(page, 'Tag')).toHaveCount(0);
});

test('Tag is offered while the tags can’t be read', async ({page, bankData}) => {
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await rateLimited(page, '**/tags', {body: {statusCode: 429, message: 'Too Many Requests'}});
  await page.goto('/insights');
  await expect(groupBy(page, 'Tag')).toBeVisible();
});
