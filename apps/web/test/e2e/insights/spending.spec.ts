import type {Page} from '@playwright/test';
import type {
  BankTransaction,
  BankTransactionBreakdown,
  OneOffPurchases,
  PeriodSpending,
  RecurringChange,
  TagSpending,
  TagWithCount,
} from '@wisp/contracts';

import {
  GYM_KEY,
  PHONE_KEY,
  homeHistory,
  homeRecurring,
  mockPeriodLists,
  mockSyntheticHome,
  oneOffPurchase,
  rankedMerchant,
  rankingPage,
  seriesLine,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {choosePeriod, compareWith, pickComparison, shownPeriod} from '../../utils/insights';
import {boxOf, expectLoaded, storeTheme} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const figure = (page: Page) => page.getByTestId('spending-figure');
const categories = (page: Page) => page.getByRole('region', {name: 'By category'});
const rows = (page: Page) => categories(page).getByRole('listitem');
const donut = (page: Page) => categories(page).getByRole('group', {name: 'Share by category'});
const merchants = (page: Page) => page.getByRole('region', {name: 'By merchant'});
const tagged = (page: Page) => page.getByRole('region', {name: 'By tag'});
const groupBy = (page: Page, name: string) =>
  page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio', {name});

const SHOPS = Array.from({length: 214}, (_, index) =>
  rankedMerchant(
    `k_${String(index + 1).padStart(32, '0')}`,
    `Example Shop ${index + 1}`,
    index < 10 ? `${400 - index * 20}.00` : '1.00',
    {mainCategory: index === 0 ? 'GROCERIES' : null},
  ),
);
// Shop 1 spends a third more than usual, Shop 2 is new, and Shop 3 moved by less than a fifth.
Object.assign(SHOPS[0], {usual: '300.00', previous: '500.00'});
Object.assign(SHOPS[1], {usual: '0.00', previous: '0.00', isNew: true});
Object.assign(SHOPS[2], {usual: '350.00', previous: '350.00'});

const TRIP: TagWithCount = {
  id: '00000000-0000-4000-8000-00000000f001',
  name: 'Lisbon trip',
  color: 'teal',
  transactionCount: 4,
};
const oneOffs = (page: Page) => page.getByRole('region', {name: 'One-off purchases'});
const changes = (page: Page) => page.getByRole('region', {name: 'Recurring changes'});
const FLIGHT = oneOffPurchase('a1', {
  date: '2026-03-12',
  displayDescription: 'Example Airline',
  category: 'TRAVEL',
  amountInBaseCurrency: '-1500.00',
});
// Its own amount is in dollars; the list shows what it cost in the main currency.
const DESK = oneOffPurchase('a2', {
  date: '2026-03-20',
  displayDescription: 'Example Desk',
  category: 'SHOPPING',
  amount: '-260.00',
  currency: 'USD',
  amountInBaseCurrency: '-240.40',
});
const WATCH = oneOffPurchase('a3', {
  date: '2026-03-22',
  displayDescription: 'Example Watch',
  category: 'NEEDS_REVIEW',
  amountInBaseCurrency: '-200.00',
});
// Waits to be categorized, so it asks nothing of the owner.
const LAMP = oneOffPurchase('a4', {
  date: '2026-03-24',
  displayDescription: 'Example Lamp',
  category: null,
  categoryStatus: 'PENDING',
  amountInBaseCurrency: '-150.00',
});
const MOBILE = seriesLine(PHONE_KEY, 'Example Mobile', '20.00');
const GYM = seriesLine(GYM_KEY, 'Example Gym', '45.00');
/** Bills that cost something else today than in March. */
const MARCH_CHANGES: RecurringChange[] = [
  {
    kind: 'PRICE_CHANGE',
    series: MOBILE,
    priceChange: {amount: '2.50', since: '2026-03-14'},
    amount: '15.00',
  },
  {
    kind: 'PRICE_CHANGE',
    series: seriesLine('a7'.repeat(16), 'Example Streaming and Television', '9.00'),
    priceChange: {amount: '-3.00', since: '2026-03-02'},
    amount: '9.00',
  },
  {kind: 'NEW_SERIES', series: GYM, firstDate: '2026-03-20', amount: '30.50'},
];
const purchasesOf = (interval: OneOffPurchases['interval'], period: string): BankTransaction[] => {
  if (interval === 'year') return period === '2026-01-01' ? [FLIGHT] : [];
  return period === '2026-03-01' ? [FLIGHT, DESK, WATCH, LAMP] : [];
};
const changesOf = (month: string) => (month === '2026-03' ? MARCH_CHANGES : []);
/** The dates the Transactions page asks its rows for after `open`. */
async function listedDates(page: Page, open: () => Promise<void>) {
  const asked = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[date][from]'),
  );
  await open();
  const query = new URL((await asked).url()).searchParams;
  return [query.get('filter[date][from]'), query.get('filter[date][to]')];
}
test('stepping to a month, changing the comparison and opening a category each stay in the address, and Back returns to them', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await page.goto('/insights');

  // November has only its rent so far, the same as every month's by the 5th.
  await expect(page.getByRole('radio', {name: 'Spending'})).toBeChecked();
  await expect(figure(page)).toHaveText('Spent so far, to 5 Nov€1,200About the same as usual');
  await expect(page.getByRole('button', {name: 'Next month'})).toBeDisabled();

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  // Usual averages April to September, and March's flight is in none of them.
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
  await expect(page.getByTestId('category-figure').first()).toHaveText('Spent€500');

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

test('the donut shows the biggest change at rest, and a slice shows itself on the way to the page its row opens', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page, {
    history: homeHistory({
      spending: (month) => {
        if (month === '2026-11') return {HOUSING_AND_UTILITIES: 1200};
        // Housing moves under a fifth of its usual, and Personal care under 0.5% of the usual month.
        return month === '2026-10'
          ? {...MANY, HOUSING_AND_UTILITIES: 1300, GROCERIES: 800, PERSONAL_CARE: 23, REFUND: -40}
          : {...MANY};
      },
    }),
  });
  await page.goto('/insights?period=2026-10');

  const centre = page.getByTestId('donut-centre');
  await expect(centre).toHaveText('Biggest changeGroceries+€300');
  // Seven slices and the rest together; the refund took nothing, so it has a row and no slice.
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
  await expect(centre).toHaveText('Groceries€80031%');
  await rest.focus();
  await expect(centre).toHaveText('2 other categories€331%');
  await rows(page).filter({hasText: 'Shopping'}).hover();
  await expect(centre).toHaveText('Shopping€2008%');
  await page.getByRole('heading', {name: 'Insights'}).hover();
  await expect(centre).toHaveText('Biggest changeGroceries+€300');

  await groceries.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-10');
  await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  // The ring's widest arc is Housing's; its right edge is three o'clock from the centre.
  const box = await boxOf(donut(page));
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height * 0.5);
  await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
});

test('a category with nothing spent is in no list, and the donut names it when it changed most', async ({
  page,
}) => {
  await mockSyntheticHome(page, {
    history: homeHistory({
      spending: (month): Record<string, number> =>
        month === '2026-10'
          ? {HOUSING_AND_UTILITIES: 1200, SHOPPING: 290}
          : {HOUSING_AND_UTILITIES: 1200, SHOPPING: 200, GROCERIES: 500},
    }),
  });
  await page.goto('/insights?period=2026-10');

  await expect(page.getByTestId('donut-centre')).toHaveText('Biggest changeGroceries−€500');
  await expect(page.getByText('Biggest change: Groceries, −€500')).toHaveCount(1);
  await expect(rows(page)).toHaveText([/^Housing and utilities/, /^Shopping/]);
});

test('a month whose data stops early counts the same days on a category’s page', async ({page}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  await page.route('**/bank-transactions/period-spending?**', (route) => {
    const spending = history.periodSpendingOf('month', '2026-10-01', '2026-11-05');
    return fulfillJson(route, {
      ...spending,
      through: '2026-10-20',
      categories: spending.categories.map((item) =>
        item.category === 'GROCERIES' ? {...item, spending: '30.00'} : item,
      ),
    } satisfies PeriodSpending);
  });
  // Through the whole month there is €10 more, after the last covered day.
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const amount = new URL(route.request().url()).searchParams.get('to') === '2026-10-20' ? 30 : 40;
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: 'month',
      by: 'category',
      periods: history.breakdown.month.category.map((period) =>
        period.start === '2026-10-01'
          ? {
              ...period,
              parts: [{key: 'GROCERIES', label: 'GROCERIES', amount: `${amount}.00`, count: 1}],
            }
          : period,
      ),
    } satisfies BankTransactionBreakdown);
  });
  await page.goto('/insights?period=2026-10');
  const row = rows(page).filter({hasText: 'Groceries'});
  await expect(row).toContainText('€30');

  expect(await listedDates(page, () => row.getByRole('link').click())).toEqual([
    '2026-10-01',
    '2026-10-20',
  ]);
  await expect(page.getByTestId('category-figure').first()).toHaveText('Spent€30');
});

test('a category’s page shows no total while the days its period counts are unknown, and says when there are none', async ({
  page,
}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  let failing = true;
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    failing
      ? fulfillJson(route, {message: 'Too Many Requests'}, 429)
      : fulfillJson(route, {
          ...history.periodSpendingOf('month', '2026-10-01', '2026-11-05'),
          through: null,
          lastCoveredDay: '2026-09-20',
        } satisfies PeriodSpending),
  );
  await page.goto('/insights/categories/GROCERIES?period=2026-10');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert')).toContainText("Couldn't load this category");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
  await expect(page.getByTestId('category-figure')).toHaveCount(0);

  failing = false;
  await main.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByRole('region', {name: 'No data for October 2026 yet'})).toContainText(
    'Your data ends on 20 September 2026.',
  );
  await expect(page.getByTestId('category-figure')).toHaveCount(0);
  await page.getByRole('radio', {name: '12 months'}).click();
  await expect(page.getByTestId('category-figure').first()).toContainText('€');
});

test('files imported without a balance keep every month and year of their transactions', async ({
  page,
}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  await page.route('**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson(route, {...history.trend, periods: []}),
  );
  await page.goto('/insights?period=2025-01');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.click();
  await expect(page).toHaveURL('/insights?period=2024-12');
  await expect(previous).toBeDisabled();

  await page.goto('/insights/categories/GROCERIES?period=2025');
  await expect(page.getByRole('radio', {name: '2025'})).toBeChecked();
  await expect(page.getByTestId('category-figure')).toHaveText([
    'Spent€6,000',
    'Average month€500',
  ]);
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}});

  test('the first tap on a slice shows it and the second opens it', async ({page}) => {
    await mockSyntheticHome(page);
    await page.goto('/insights?period=2026-10');
    const centre = page.getByTestId('donut-centre');
    const box = await boxOf(donut(page));
    const tap = () => page.touchscreen.tap(box.x + box.width * 0.92, box.y + box.height * 0.5);
    await tap();
    await expect(centre).toHaveText('Housing and utilities€1,20060%');
    await expect(page).toHaveURL('/insights?period=2026-10');
    await tap();
    await expect(page).toHaveURL('/insights/categories/HOUSING_AND_UTILITIES?period=2026-10');
  });
});

test('a year adds up its months, compares through the same day, and opens its categories for the year', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await page.goto('/insights?period=2025-08&compare=lastYear');

  // August 2024 is before the history, so there is nothing to compare with.
  await expect(figure(page)).toHaveText(
    'Spent€2,000Not enough history to compare with August 2024',
  );
  await expect(rows(page).first()).toHaveText('Housing and utilities60%€1,200');

  await choosePeriod(page, 'August 2025', 'All of 2025');
  await expect(page).toHaveURL('/insights?period=2025&compare=lastYear');
  await expect(compareWith(page)).toHaveText('usual');
  await page.getByRole('button', {name: 'Next year'}).click();
  await expect(page).toHaveURL('/insights?period=2026&compare=lastYear');
  // Only 2025 is whole, and one year is not a usual one.
  await expect(figure(page)).toHaveText(
    'Spent so far, to 5 Nov€22,700Not enough history to compare with usual',
  );
  await compareWith(page).click();
  await expect(page.getByRole('menuitemradio')).toHaveText(['Usual year', 'Previous year']);
  await page.getByRole('menuitemradio', {name: 'Previous year'}).click();
  await expect(figure(page)).toHaveText('Spent so far, to 5 Nov€22,700€1,500 more than 2025');
  await rows(page).filter({hasText: 'Travel'}).getByRole('link').click();
  await expect(page).toHaveURL('/insights/categories/TRAVEL?period=2026&compare=previous');
  // One €1,500 flight over ten complete months.
  await expect(page.getByTestId('category-figure')).toHaveText([
    'Spent€1,500',
    'Average month€150',
  ]);
  await page.goBack();

  await shownPeriod(page, '2026').click();
  const choice = page.getByRole('dialog', {name: 'Choose a month or year'});
  await expect(choice.getByRole('radio', {name: 'December 2026'})).toBeDisabled();
  await expect(choice.getByRole('button', {name: 'Next year'})).toBeDisabled();
  await choice.getByRole('button', {name: 'Previous year'}).click();
  await choice.getByRole('button', {name: 'Previous year'}).click();
  // The history starts in December 2024.
  await expect(choice.getByRole('radio', {name: 'November 2024'})).toBeDisabled();
  await expect(choice.getByRole('button', {name: 'Previous year'})).toBeDisabled();
  await choice.getByRole('radio', {name: 'December 2024'}).click();
  await expect(choice).toHaveCount(0);
  await expect(page).toHaveURL('/insights?period=2024-12&compare=previous');
  await expect(shownPeriod(page, 'December 2024')).toBeVisible();
});

test('in a short window the choice of periods scrolls to the whole year', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 280});
  await mockSyntheticHome(page);
  await page.goto('/insights?period=2026-09');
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

test('a period outside the data says which days the data covers', async ({page}) => {
  await mockSyntheticHome(page);
  await page.goto('/insights?period=2024-11');
  await expect(page.getByRole('region', {name: 'No data for November 2024'})).toContainText(
    'Your data starts on 1 December 2024.',
  );
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();
  await expect(categories(page)).toHaveCount(0);
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'December 2024')).toBeVisible();
  await expect(figure(page)).toContainText('€');
  await expect(page.getByRole('button', {name: 'Previous month'})).toBeDisabled();

  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(route, {
      ...homeHistory().periodSpendingOf('month', '2026-11-01', '2026-11-05'),
      through: null,
      lastCoveredDay: '2026-10-28',
      comparisons: {usual: null, previous: null, lastYear: null},
      total: {spending: '0.00', usual: null, previous: null, lastYear: null},
      categories: [],
    } satisfies PeriodSpending),
  );
  await page.goto('/insights');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data ends on 28 October 2026.',
  );
  // A month between two stretches of data.
  await page.goto('/insights?period=2026-08');
  await expect(page.getByRole('region', {name: 'No data for August 2026'})).toContainText(
    "Your data doesn't cover these days.",
  );
});

test('a month lists its one-off purchases and what changed in its bills, each opening its own details, and a year its purchases alone', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await mockPeriodLists(page, {purchases: purchasesOf, changes: changesOf});
  const recurring = homeRecurring();
  const [bill] = recurring.expenses.series;
  recurring.expenses.series.push({...bill, key: GYM_KEY, name: 'Example Gym'});
  await mockJson(page, '**/recurring-series?**', recurring);
  for (const purchase of [FLIGHT, DESK])
    await mockJson(page, `**/bank-transactions/${purchase.id}`, purchase);
  await page.goto('/insights?period=2026-03');

  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Airline12 Mar · Travel€1,500.00',
    'Example Desk20 Mar · Shopping€240.40',
    'Example Watch22 Mar · Uncategorized€200.00',
    'Example Lamp24 Mar · Uncategorized€150.00',
  ]);
  const uncategorized = oneOffs(page)
    .getByRole('listitem')
    .filter({hasText: 'Example Watch'})
    .getByText('Uncategorized', {exact: true});
  await expect(uncategorized).toHaveClass(/text-warning/);
  await expect(oneOffs(page).locator('.text-warning', {hasText: 'Uncategorized'})).toHaveCount(1);
  // At March's prices: the phone went up again since, and the gym costs more now.
  await expect(changes(page).getByRole('listitem')).toHaveText([
    'Example Mobile went up €2.50€15.00 since 14 Mar',
    'Example Streaming and Television went down €3.00€9.00 since 2 Mar',
    'New recurring payment: Example Gym€30.50 · first on 20 Mar',
  ]);
  const split = await boxOf(categories(page));
  for (const section of [oneOffs(page), changes(page)]) {
    const {x, width} = await boxOf(section);
    expect({x, width}).toEqual({x: split.x, width: split.width});
  }

  await oneOffs(page)
    .getByRole('link', {name: /^Example Desk/})
    .click();
  await expect(page).toHaveURL(`/transactions?transactionId=${DESK.id}`);
  await expect(
    page.getByRole('complementary').getByRole('heading', {name: 'Example Desk'}),
  ).toBeVisible();
  await page.goBack();
  await changes(page)
    .getByRole('link', {name: /Example Gym/})
    .click();
  await expect(
    page.getByRole('complementary').getByRole('heading', {name: 'Example Gym'}),
  ).toBeVisible();
  await expect(page).toHaveURL(`/recurring?series=${GYM_KEY}`);
  await page.goBack();
  await expect(oneOffs(page).getByRole('listitem')).toHaveCount(4);
  const month = page.getByRole('link', {name: 'Every transaction in March'});
  expect(await listedDates(page, () => month.click())).toEqual(['2026-03-01', '2026-03-31']);
  await page.goBack();

  await choosePeriod(page, 'March 2026', 'All of 2026');
  await expect(page).toHaveURL('/insights?period=2026');
  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Airline12 Mar · Travel€1,500.00',
  ]);
  await expect(changes(page)).toHaveCount(0);
  const year = page.getByRole('link', {name: 'Every transaction in 2026'});
  expect(await listedDates(page, () => year.click())).toEqual(['2026-01-01', '2026-12-31']);
});

test('a month with no one-off purchase and no change in its bills shows neither section', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  await mockPeriodLists(page, {purchases: purchasesOf, changes: changesOf});
  const answered = Promise.all(
    [/\/one-off-purchases\?.*period=2026-10-01/, /\/recurring-series\/changes\?month=2026-10/].map(
      (read) => page.waitForResponse(read),
    ),
  );
  await page.goto('/insights?period=2026-10');
  await answered;
  await expect(figure(page)).toContainText('€2,000');
  await expectLoaded(page);
  await expect(page.getByRole('link', {name: 'Every transaction in October'})).toBeVisible();
  await expect(oneOffs(page)).toHaveCount(0);
  await expect(changes(page)).toHaveCount(0);
});

for (const {name, read} of [
  {name: 'one-off purchases', read: '**/bank-transactions/one-off-purchases?**'},
  {name: 'recurring changes', read: '**/recurring-series/changes?**'},
])
  test(`${name} that fail to load say so beside the rest of the month, and Try again fills them in`, async ({
    page,
  }) => {
    await mockSyntheticHome(page);
    await mockPeriodLists(page, {purchases: purchasesOf, changes: changesOf});
    let failing = true;
    await page.route(read, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto('/insights?period=2026-03');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(`Couldn't load ${name}`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load ${name}`))).toBe(1);
    await expect(figure(page)).toContainText('€3,500');
    failing = false;
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(alert).toHaveCount(0);
    await expect(oneOffs(page).getByRole('listitem')).toHaveCount(4);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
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
  test(`the old address ${address} opens Insights on ${shows}`, async ({page}) => {
    await mockSyntheticHome(page);
    await page.goto(address);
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
  test(`the address ${address} opens ${shows}`, async ({page}) => {
    await mockSyntheticHome(page);
    await page.goto(`/insights${address}`);
    await expect(shownPeriod(page, shows)).toBeVisible();
    await expect(page.getByRole('region', {name: `Spent in ${shows}`})).toContainText('€');
    await expect(rows(page).first()).toContainText('Housing and utilities');
  });

for (const {width, by, count} of [
  {width: 1440, by: 'category', count: 7},
  {width: 390, by: 'category', count: 7},
  {width: 1440, by: 'merchant', count: 10},
  {width: 390, by: 'merchant', count: 10},
  {width: 1440, by: 'tag', count: 10},
  {width: 390, by: 'tag', count: 10},
])
  test(`at ${width}px the headings stand where they were while the next visit by ${by} loads, and each figure waits for its own answer`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockSyntheticHome(page);
    await mockPeriodLists(page, {purchases: purchasesOf, changes: changesOf});
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, rankingPage(SHOPS, new URL(route.request().url()).searchParams)),
    );
    await mockJson(page, '**/tags', [TRIP]);
    await page.route('**/tags/spending?**', (route) =>
      fulfillJson(route, tagSpendingOf('2026-10-01')),
    );
    const grouped = page.getByRole('region', {name: `By ${by}`});
    const list = grouped.getByRole('listitem');
    await page.goto(`/insights?period=2026-03&by=${by}`);
    await expect(list).toHaveCount(count);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
    const places = async () => {
      const [list, heading, purchases, bills, all] = await Promise.all([
        boxOf(grouped),
        boxOf(grouped.getByRole('heading')),
        boxOf(oneOffs(page).getByRole('heading')),
        boxOf(changes(page).getByRole('heading')),
        boxOf(page.getByRole('link', {name: 'Every transaction in March'})),
      ]);
      return {height: list.height, tops: [heading.y, purchases.y, bills.y, all.y]};
    };
    const loaded = await places();

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    for (const read of [
      '**/bank-transactions/period-spending?**',
      '**/merchants/ranking?**',
      '**/tags/spending?**',
      '**/bank-transactions/one-off-purchases?**',
      '**/recurring-series/changes?**',
    ])
      await page.route(read, async (route) => {
        await held;
        await route.fallback();
      });
    try {
      await page.reload();
      await expect(figure(page)).toHaveAttribute('aria-busy', 'true');
      await expect(figure(page)).toHaveText('Spent');
      expect(await places()).toEqual(loaded);
    } finally {
      release();
    }
    await expect(list).toHaveCount(count);
    expect(await places()).toEqual(loaded);
  });

for (const {width, period} of [
  {width: 1440, period: '12m'},
  {width: 390, period: '12m'},
  {width: 1440, period: '2026-03'},
])
  test(`at ${width}px nothing above a category’s lists moves while its ${period} page loads`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockSyntheticHome(page);
    const transactions = page.getByRole('region', {name: 'Transactions'});
    const places = async () => {
      const boxes = await Promise.all([
        boxOf(page.getByRole('radiogroup', {name: 'Period'})),
        boxOf(page.getByRole('region', {name: 'Spending'})),
        boxOf(transactions),
      ]);
      return boxes.map(({y}) => Math.round(y));
    };
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      /\/bank-transactions(\/(period-spending|cash-flow|balance-trend|breakdown))?\?/,
      async (route) => {
        await held;
        await route.fallback();
      },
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
}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  let failing = true;
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
  );
  await page.goto('/insights?period=2026-10');
  await expect(page.getByRole('alert')).toContainText("Couldn't load your spending");
  expect(await countAfterToasts(page, page.getByText("Couldn't load your spending"))).toBe(1);
  await expect(page.getByRole('button', {name: 'Next month'})).toBeEnabled();
  await expect(rows(page)).toHaveCount(0);
  await groupBy(page, 'Merchant').click();
  await expect(merchants(page)).toContainText('Example Landlord');
  await groupBy(page, 'Tag').click();
  await expect(page.getByText('No tagged spending in this period.')).toBeVisible();
  await groupBy(page, 'Category').click();
  failing = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(figure(page)).toContainText('€2,000');
});

test('a category whose spending is rate-limited while its history fails says how long to wait', async ({
  page,
}) => {
  // The server error is retried before it counts as failed.
  test.slow();
  await mockSyntheticHome(page);
  let serverErrorFinal!: () => void;
  const serverErrorDone = new Promise<void>((resolve) => (serverErrorFinal = resolve));
  let serverErrors = 0;
  await page.route('**/bank-transactions/cash-flow?**', (route) => {
    // The query client retries a server error three times, so the fourth answer is final.
    if (++serverErrors === 4) serverErrorFinal();
    return fulfillJson(route, {message: 'Synthetic server error'}, 500);
  });
  await page.route('**/bank-transactions/breakdown?**', async (route) => {
    // Answered once the history has failed for good, so the page holds both failures.
    await serverErrorDone;
    return fulfillJson(route, {retryAfterSeconds: 30}, 429);
  });
  await page.goto('/insights/categories/GROCERIES');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    "Couldn't load this categoryToo many requests for now. Try again in about 30 seconds.",
    {timeout: 15_000},
  );
  expect(await countAfterToasts(page, page.getByText("Couldn't load this category"))).toBe(1);
});

test('grouping by merchant stays in the address, lists every merchant in place and opens one beside the list', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await page.route('**/merchants/ranking?**', (route) =>
    fulfillJson(route, rankingPage(SHOPS, new URL(route.request().url()).searchParams)),
  );
  await page.goto('/insights?period=2026-10');
  await expect(page.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio')).toHaveText([
    'Category',
    'Merchant',
  ]);
  await groupBy(page, 'Merchant').click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  // Ten from €400 down to €220 and 204 of €1 come to €3,304.
  const list = merchants(page).getByRole('listitem');
  await expect(list).toHaveCount(10);
  await expect(list.nth(0)).toHaveText('Example Shop 112%€400+€100');
  await expect(list.nth(1)).toHaveText('Example Shop 212%€380New');
  await expect(list.nth(2)).toHaveText('Example Shop 311%€360');
  const slices = merchants(page).getByRole('group', {name: 'Share by merchant'});
  await expect(slices.getByRole('link')).toHaveCount(7);
  await expect(slices.getByRole('img')).toHaveAccessibleName('207 other merchants, €924, 28%');
  await expect(page.getByTestId('donut-centre')).toHaveText('Biggest changeExample Shop 2+€380');

  await pickComparison(page, 'Previous month');
  await expect(list.nth(0)).toHaveText('Example Shop 112%€400−€100');
  await pickComparison(page, 'Usual month');
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  const all = merchants(page).getByRole('button', {name: 'All 214 merchants'});
  const before = await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))]);
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(214);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  expect(await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))])).toEqual(before);
  await expect(list.last()).toContainText('Example Shop 214<1%€1');
  await expect(all).toHaveCount(0);
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');

  await page.route(`**/merchants/${SHOPS[1].id}**`, (route) =>
    fulfillJson(route, {message: 'Too Many Requests'}, 429),
  );
  await list.nth(1).getByRole('link').click();
  await expect(page).toHaveURL(`/insights?period=2026-10&by=merchant&merchant=${SHOPS[1].id}`);
  const details = page.getByRole('complementary', {name: 'Merchant'});
  await expect(details.getByRole('alert')).toContainText("Couldn't load this merchant");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(list.nth(1).getByRole('link')).toHaveAttribute('aria-current', 'page');
  await expect(list).toHaveCount(214);
  await details.getByRole('button', {name: 'Close'}).click();
  await expect(page).toHaveURL('/insights?period=2026-10&by=merchant');
  await expect(details).toHaveCount(0);

  await groupBy(page, 'Category').click();
  await expect(page).toHaveURL('/insights?period=2026-10');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await page.goBack();
  await expect(list.first()).toContainText('Example Shop 1');
});

for (const theme of ['light', 'dark'] as const)
  test(`in ${theme}, brand logos give each merchant's slice its logo's hue at one lightness, and category logos one neutral shade`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await storeTheme(page, theme);
    await mockSyntheticHome(page);
    await page.route('**/merchant-logos/**', (route) => route.fulfill({status: 404}));
    // Two reds, a light yellow, a dark blue, a pale brown, and a logo without enough colour.
    const colors = ['#cc3322', '#dd2c20', '#ffdd00', '#102a83', '#a08a78', null];
    const shops = SHOPS.slice(0, 9).map((shop, index) => ({
      ...shop,
      logoUrl: index < colors.length ? `/merchant-logos/${shop.id}/v1` : null,
      logoColor: colors[index] ?? null,
    }));
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, rankingPage(shops, new URL(route.request().url()).searchParams)),
    );
    const slices = merchants(page).getByRole('group', {name: 'Share by merchant'});
    const strokes = async () => {
      await expect(slices.getByRole('link')).toHaveCount(7);
      return slices
        .locator(':is(a, g) circle:not([stroke="transparent"])')
        .evaluateAll((circles) => circles.map((circle) => getComputedStyle(circle).stroke));
    };

    await page.goto('/insights?period=2026-10&by=merchant');
    const [neutral, ...others] = await strokes();
    const rest = others.pop();
    expect(new Set(others)).toEqual(new Set([neutral]));
    expect(rest).not.toBe(neutral);

    await page.evaluate(() => localStorage.setItem('merchant-logo-style', 'brand'));
    await page.reload();
    const branded = await strokes();
    const oklch = branded.slice(0, 5).map((stroke) => {
      const [lightness, chroma, hue] = stroke
        .match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/)!
        .slice(1)
        .map(Number);
      return {lightness, chroma, hue};
    });
    const lightness = theme === 'light' ? 0.56 : 0.765;
    expect(oklch.map((color) => color.lightness)).toEqual(Array(5).fill(lightness));
    // The logos' own OKLCH hues; only the brown is below the cap on chroma.
    for (const [index, hue] of [30, 29, 98, 266, 61].entries())
      expect(Math.abs(oklch[index].hue - hue), colors[index]!).toBeLessThan(3);
    expect(oklch.slice(0, 4).map(({chroma}) => chroma)).toEqual(Array(4).fill(0.13));
    expect(oklch[4].chroma).toBeLessThan(0.05);
    expect(branded.slice(5)).toEqual([neutral, neutral, rest]);

    // Two merchants of nearly one colour are still named, by the centre and by their rows.
    await slices.getByRole('link').nth(1).focus();
    await expect(page.getByTestId('donut-centre')).toContainText('Example Shop 2');
    await expect(merchants(page).getByRole('listitem').nth(1)).toContainText('Example Shop 2');
  });

/** October: twelve tags of which two share a purchase, the last one only refunded. November: the trip alone. */
const tagSpendingOf = (period: string): TagSpending => {
  const october = period === '2026-10-01';
  const spent = (index: number) => (index === 11 ? -40 : 600 - index * 50);
  const tags = Array.from({length: october ? 12 : 1}, (_, index) => ({
    id:
      index === 0 ? TRIP.id : `00000000-0000-4000-8000-00000000f1${String(index).padStart(2, '0')}`,
    name: index === 0 ? TRIP.name : `Example tag ${index + 1}`,
    color: TRIP.color,
    isNew: false,
    spending: october ? `${spent(index)}.00` : '240.00',
    usual: index === 0 ? '90.00' : null,
    previous: null,
    lastYear: null,
  }));
  return {
    baseCurrency: 'EUR',
    interval: 'month',
    start: period,
    end: october ? '2026-10-31' : '2026-11-30',
    through: october ? '2026-10-31' : '2026-11-05',
    ...(period >= '2026-10'
      ? {tagged: october ? '1500.00' : '240.00', tags}
      : {tagged: '0.00', tags: []}),
  };
};
const mockTagSpending = (page: Page) =>
  page.route('**/tags/spending?**', (route) =>
    fulfillJson(route, tagSpendingOf(new URL(route.request().url()).searchParams.get('period')!)),
  );

test('grouping by tag shows how much of the period is tagged and each tag’s share and change, and opens a tag’s transactions in the period', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await mockTagSpending(page);
  await page.goto('/insights');
  await groupBy(page, 'Tag').click();
  await expect(page).toHaveURL('/insights?by=tag');
  const list = tagged(page).getByRole('listitem');
  const centre = page.getByTestId('donut-centre');
  await expect(list).toHaveText(['Lisbon trip20%€240+€150']);
  // Alone, a tag is everything that is tagged.
  await expect(centre).toHaveText('Lisbon trip€24020% of spending');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(centre).toHaveText('Tagged€1,50075% of spending');
  await expect(list).toHaveCount(10);
  await list.nth(1).hover();
  await expect(centre).toHaveText('Example tag 2€55028% of spending');
  const all = tagged(page).getByRole('button', {name: 'All 12 tags'});
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(12);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  await expect(list.last()).toHaveText('Example tag 12−€40');
  await page.keyboard.press('Tab');
  await expect(centre).toHaveText('Example tag 12−€40');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(tagged(page)).toContainText('No tagged spending in this period.');
  await page.goBack();
  await page.goBack();

  const listed = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[tagIds][]'),
  );
  await tagged(page).getByRole('link').click();
  const filter = new URL((await listed).url()).searchParams;
  expect(filter.getAll('filter[tagIds][]')).toEqual([TRIP.id]);
  expect(filter.get('filter[date][from]')).toBe('2026-11-01');
  expect(filter.get('filter[date][to]')).toBe('2026-11-05');
});

test('the ring shows what is tagged, not the only tag listed, when a refund cancels another tag out', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await mockJson(page, '**/tags/spending?**', {...tagSpendingOf('2026-11-01'), tagged: '0.00'});
  await page.goto('/insights?by=tag');
  const centre = page.getByTestId('donut-centre');
  await expect(centre).toHaveText('Tagged€0');
  await tagged(page).getByRole('link').hover();
  await expect(centre).toHaveText('Lisbon trip€24020% of spending');
});

test('the ring shows what is tagged when one refund cancels every tag out', async ({page}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await mockJson(page, '**/tags/spending?**', {
    ...tagSpendingOf('2026-11-01'),
    tags: [],
    tagged: '60.00',
  });
  await page.goto('/insights?by=tag');
  await expect(page.getByTestId('donut-centre')).toHaveText('Tagged€605% of spending');
  await expect(page.getByText('No tagged spending in this period.')).toHaveCount(0);
});

test('when the period’s spending can’t be read, the tags show their amounts and an empty ring', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await mockTagSpending(page);
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(route, {message: 'Too Many Requests'}, 429),
  );
  await page.goto('/insights?by=tag');
  await expect(tagged(page).getByRole('listitem')).toHaveText(['Lisbon trip€240']);
  const centre = page.getByTestId('donut-centre');
  await expect(centre).toHaveText('Lisbon trip€240');
  await expect(centre.locator('xpath=..').locator('circle').last()).toHaveAttribute(
    'stroke-dasharray',
    /^0 /,
  );
});

test('a month of refunds only shows what is tagged without a share', async ({page}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  const {tags, ...rest} = tagSpendingOf('2026-11-01');
  await mockJson(page, '**/tags/spending?**', {
    ...rest,
    tagged: '-150.00',
    tags: [
      {...tags[0], spending: '-110.00'},
      {...tags[0], id: '00000000-0000-4000-8000-00000000f102', name: 'Work', spending: '-120.00'},
    ],
  });
  const spending = homeHistory().periodSpendingOf('month', '2026-11-01', '2026-11-05');
  await mockJson(page, '**/bank-transactions/period-spending?**', {
    ...spending,
    total: {...spending.total, spending: '-150.00'},
    categories: [{...spending.categories[0], spending: '-150.00'}],
  });
  await page.goto('/insights?by=tag');
  await expect(tagged(page).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByTestId('donut-centre')).toHaveText('Tagged−€150');
});

test('the tags wait for the period’s spending, which their shares are measured against', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  await mockJson(page, '**/tags', [TRIP]);
  await mockTagSpending(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/bank-transactions/period-spending?**', async (route) => {
    await held;
    await route.fallback();
  });
  const tags = page.waitForResponse('**/tags/spending?**');
  try {
    await page.goto('/insights?by=tag');
    await (await tags).finished();
    await expect(page.getByText('Loading spending by tag')).toBeVisible();
    await expect(tagged(page)).not.toContainText('Lisbon trip');
  } finally {
    release();
  }
  await expect(tagged(page).getByRole('listitem')).toHaveText(['Lisbon trip20%€240+€150']);
});

test('an address that groups by tag opens categories for an owner without tags', async ({page}) => {
  await mockSyntheticHome(page);
  await page.goto('/insights?by=tag');
  await expect(rows(page).first()).toContainText('Housing and utilities');
  await expect(groupBy(page, 'Category')).toBeChecked();
  await expect(groupBy(page, 'Tag')).toHaveCount(0);
});

test('Tag is offered while the tags can’t be read', async ({page}) => {
  await mockSyntheticHome(page);
  await page.route('**/tags', (route) => fulfillJson(route, {message: 'Too Many Requests'}, 429));
  await page.goto('/insights');
  await expect(groupBy(page, 'Tag')).toBeVisible();
});

for (const {by, read, section} of [
  {by: 'merchant', read: '**/merchants/ranking?**', section: merchants},
  {by: 'tag', read: '**/tags/spending?**', section: tagged},
])
  test(`spending by ${by} that fails to load says so and loads again on request`, async ({
    page,
  }) => {
    await mockSyntheticHome(page);
    await mockJson(page, '**/tags', [TRIP]);
    let failing = true;
    await page.route(read, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto(`/insights?period=2026-10&by=${by}`);
    await expect(section(page).getByRole('alert')).toContainText(`Couldn't load your ${by}s`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load your ${by}s`))).toBe(1);
    failing = false;
    await section(page).getByRole('button', {name: 'Try again'}).click();
    await expect(section(page).getByRole('alert')).toHaveCount(0);
    await expect(section(page)).toContainText(
      by === 'merchant' ? 'Example Landlord' : 'No tagged spending in this period.',
    );
  });
