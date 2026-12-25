import type {Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {mockPeriodLists, oneOffPurchase, seriesLine} from '../../data/home-history.data';
import {GYM, periodListsBankData} from '../../data/spending-bank-data.data';
import {expect, test, transactionDetails} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {boxOf, expectLoaded, setTextSize} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {
  choosePeriod,
  spentFigure as figure,
  listedDates,
  openTrends,
  shownPeriod,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const oneOffs = (page: Page) => page.getByRole('region', {name: 'One-off purchases'});
const changes = (page: Page) => page.getByRole('region', {name: 'Recurring changes'});

test('a month lists its biggest one-off purchases and what changed in its bills, each opening its own details, and a year its purchases alone', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, periodListsBankData(), '/trends?period=2026-03-01');

  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Desk, tagged Lisbon trip20 Mar · Shopping · Lisbon trip-€240.40Original amount -$260.00',
    'Example Watch, tagged Example tag 222 Mar · Uncategorized · Example tag 2-€200.00',
    'Example Lamp24 Mar · Categorizing…-€150.00',
  ]);
  await expect(changes(page).getByRole('listitem')).toHaveText([
    'Example Mobile went up €2.50€15.00 since 14 Mar',
    'Example Streaming and Television went down €3.00€9.00 since 2 Mar',
    'New recurring payment: Example Gym€30.50 · first on 20 Mar',
  ]);
  const chart = await boxOf(figure(page));
  for (const section of [oneOffs(page), changes(page)]) {
    const {x, width} = await boxOf(section);
    expect({x, width}).toEqual({x: chart.x, width: chart.width});
  }

  await oneOffs(page)
    .getByRole('link', {name: /^Example Desk/})
    .click();
  await expect(page).toHaveURL(/\/transactions\?transactionId=/);
  await expect(transactionDetails(page).heading('Example Desk')).toBeVisible();
  await page.goBack();
  await changes(page)
    .getByRole('link', {name: new RegExp(GYM)})
    .click();
  await expect(page.getByRole('complementary').getByRole('heading', {name: GYM})).toBeVisible();
  await expect(page).toHaveURL(/\/upcoming\?series=/);
  await page.goBack();
  await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
  const month = page.getByRole('link', {name: 'Every transaction in March'});
  expect(await listedDates(page, () => month.click())).toEqual(['2026-03-01', '2026-03-31']);
  await page.goBack();

  await choosePeriod(page, 'Year');
  await expect(page).toHaveURL('/trends?period=2026-01-01&interval=year');
  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Airline12 Jun · Travel-€1,500.00',
    /^Example Desk, /,
    /^Example Watch, /,
  ]);
  await expect(changes(page)).toHaveCount(0);
  const year = page.getByRole('link', {name: 'Every transaction in 2026'});
  expect(await listedDates(page, () => year.click())).toEqual(['2026-01-01', '2026-12-31']);
});

test('a month with no one-off purchase and no change in its bills shows neither section', async ({
  page,
  bankData,
}) => {
  const answered = Promise.all(
    [/\/one-off-purchases\?/, /\/recurring-series\/changes\?/].map((read) =>
      page.waitForResponse(read),
    ),
  );
  await openTrends(
    page,
    bankData,
    cashFlowBankData({spending: () => ({HOUSING_AND_UTILITIES: 1200})}),
    '/trends?period=2026-10-01',
  );
  await answered;
  await expect(figure(page)).toContainText('€1,200');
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
    bankData,
  }) => {
    await bankData(periodListsBankData());
    await page.clock.setFixedTime(HOME_NOW);
    let failing = true;
    await rateLimited(page, read, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await page.goto('/trends?period=2026-03-01');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(`Couldn't load ${name}`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load ${name}`))).toBe(1);
    await expect(figure(page)).toContainText('€1,');
    failing = false;
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(alert).toHaveCount(0);
    await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
  });

for (const {width, by, count} of [
  {width: 1440, by: 'category', count: 5},
  {width: 390, by: 'category', count: 5},
  {width: 1440, by: 'merchant', count: 7},
  {width: 390, by: 'merchant', count: 7},
  {width: 1440, by: 'tag', count: 2},
  {width: 390, by: 'tag', count: 2},
])
  test(`at ${width}px the headings stand where they were while the next visit by ${by} loads, and each figure waits for its own answer`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const grouped = page.getByRole('region', {name: `By ${by}`});
    const list = grouped.getByRole('listitem');
    await openTrends(page, bankData, periodListsBankData(), `/trends?period=2026-03-01&by=${by}`);
    await expect(list).toHaveCount(count);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
    const places = async () => {
      const [list, heading, purchases, bills] = await Promise.all([
        boxOf(grouped),
        boxOf(grouped.getByRole('heading')),
        boxOf(oneOffs(page).getByRole('heading')),
        boxOf(changes(page).getByRole('heading')),
      ]);
      return {height: list.height, tops: [heading.y, purchases.y, bills.y]};
    };
    const loaded = await places();

    const releases: (() => void)[] = [];
    for (const read of [
      '**/bank-transactions/period-spending?**',
      '**/merchants/ranking?**',
      '**/tags/spending?**',
      '**/bank-transactions/one-off-purchases?**',
      '**/recurring-series/changes?**',
    ])
      releases.push(await holdRequests(page, read));
    try {
      await page.reload();
      await expect(page.getByText(`Loading spending by ${by}`)).toBeAttached();
      expect(await places()).toEqual(loaded);
    } finally {
      for (const release of releases) release();
    }
    await expect(list).toHaveCount(count);
    expect(await places()).toEqual(loaded);
  });

test('on a phone, stepping to another month shows the heading of a list once what stands above it is there', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  await mockPeriodLists(page, {
    purchases: (_, month) =>
      ['a1', 'b2', 'c3'].slice(month === '2026-03-01' ? 0 : 2).map((id) => oneOffPurchase(id, {})),
    changes: () => [
      {
        kind: 'NEW_SERIES',
        series: seriesLine('a1'.repeat(16), 'Example Gym', '20.50'),
        firstDate: '2026-02-20',
        amount: '20.50',
      },
    ],
  });
  await openTrends(page, bankData, periodListsBankData(), '/trends?period=2026-02-01');
  await expect(changes(page).getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(changes(page).getByRole('listitem')).toHaveCount(1);
  const releaseSpending = await holdRequests(page, '**/bank-transactions/period-spending?**');
  const releaseOneOffs = await holdRequests(page, '**/bank-transactions/one-off-purchases?**');
  try {
    await page.getByRole('button', {name: 'Next month'}).click();
    await expect(shownPeriod(page, 'Mar 2026')).toBeVisible();
    await expect(page.getByText('Loading spending by category')).toBeAttached();
    await expect(oneOffs(page)).toHaveCount(0);
    await expect(changes(page)).toHaveCount(0);
    releaseSpending();
    await expect(oneOffs(page).getByRole('heading')).toBeVisible();
    await expect(changes(page)).toHaveCount(0);
  } finally {
    releaseSpending();
    releaseOneOffs();
  }
  await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
  await expect(changes(page).getByRole('listitem')).toHaveCount(1);
});

test('on a phone, going back by keyboard keeps each control clear of the pinned header', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 640});
  await setTextSize(page, '150%');
  await openTrends(page, bankData, periodListsBankData(), '/trends?period=2026-03-01');
  await expect(changes(page).getByRole('listitem')).toHaveCount(3);
  await expectLoaded(page);
  await page.getByRole('link', {name: 'Every transaction in March'}).focus();
  const chart = page.getByRole('slider', {name: 'Spending up to and including the day'});
  const covered: number[] = [];
  while (!(await chart.evaluate((slider) => slider === document.activeElement))) {
    await page.keyboard.press('Shift+Tab');
    covered.push(
      await page.evaluate(() => {
        const bottomOf = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect().bottom;
        const {top} = document.activeElement!.getBoundingClientRect();
        return Math.max(0, Math.round(bottomOf('[data-opener-part="header"]') - top));
      }),
    );
  }
  expect(covered.length).toBeGreaterThan(10);
  expect(covered.filter((by) => by > 0)).toEqual([]);
});
