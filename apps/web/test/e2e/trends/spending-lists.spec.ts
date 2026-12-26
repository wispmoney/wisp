import type {Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {mockPeriodLists, oneOffPurchase, seriesLine} from '../../data/home-history.data';
import {
  GYM,
  periodListsBankData,
  tagSpendingBankData,
  withRows,
} from '../../data/spending-bank-data.data';
import {expect, test, transactionDetails} from '../../fixtures';
import {holdRequests, rateLimited, staggerHome} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {boxOf, expectLoaded, pageScroller, setTextSize, wheelPage} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {countAfterToasts} from '../../utils/toasts';
import {
  type BankData,
  byMerchant,
  byTag,
  categoryRows,
  choosePeriod,
  spentFigure as figure,
  groupBy,
  listedDates,
  openTrends,
  shownPeriod,
  spent,
  watchGrouping,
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

for (const {width, by, count, headings} of [
  {width: 1440, by: 'category', count: 5, headings: 1},
  {width: 390, by: 'category', count: 5, headings: 0},
  {width: 1440, by: 'merchant', count: 7, headings: 1},
  {width: 390, by: 'merchant', count: 7, headings: 0},
  {width: 1440, by: 'tag', count: 2, headings: 1},
  {width: 390, by: 'tag', count: 2, headings: 0},
])
  test(`at ${width}px the next visit by ${by} shows only the headings with nothing unknown above them, and nothing readable moves when its answers come`, async ({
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
    await recordPlaces(page);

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
      expect(await boxOf(grouped.getByRole('heading'))).toMatchObject({y: loaded.tops[0]});
      await expect(oneOffs(page)).toHaveCount(headings);
      await expect(changes(page)).toHaveCount(0);
    } finally {
      for (const release of releases) release();
    }
    await expect(list).toHaveCount(count);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
    expect(await places()).toEqual(loaded);
    expect(await movedPlaces(page)).toEqual([]);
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

const answered = (page: Page, delay: number) =>
  staggerHome(page, [
    ['**/merchants/ranking?**', delay],
    ['**/tags/spending?**', delay],
  ]);

// Playwright: scrolls a target out of the page's scroll padding before it clicks.
const CLEAR_OF_FOCUS_ROOM = 19;

async function openScrolledToTabs(page: Page, bankData: BankData) {
  const purchases = ['Example Boat', 'Example Piano', 'Example Sofa'].map((name) =>
    paid('2026-10-20', '-1500.00', name, 'SHOPPING'),
  );
  const data = withRows(tagSpendingBankData(), ...purchases);
  await openTrends(page, bankData, data, '/trends?period=2026-10-01');
  await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
  await expectLoaded(page);
  const tabs = page.getByRole('tablist', {name: 'Group by'});
  const header = await boxOf(page.locator('[data-opener-part="header"]'));
  const gap = async () => (await boxOf(tabs)).y - header.y - header.height;
  await wheelPage(spent(page).label, (await gap()) - CLEAR_OF_FOCUS_ROOM);
  expect(await pageScroller(page).evaluate(({scrollTop}) => scrollTop)).toBeGreaterThan(100);
  expect(await gap()).toBeGreaterThanOrEqual(0);
  expect(await gap()).toBeLessThan(2 * CLEAR_OF_FOCUS_ROOM);
}

const GROUPINGS = [
  ['Merchant', byMerchant],
  ['Tag', byTag],
] as const;

for (const {width, height} of [
  {width: 390, height: 844},
  {width: 768, height: 1024},
]) {
  for (const delay of [0, 60])
    test(`at ${width} x ${height}, another grouping answered in ${delay} ms takes the place of the shown one at once, with the tabs still and nothing grey`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height});
      (await answered(page, delay)).release();
      await openScrolledToTabs(page, bankData);
      for (const [name, rows] of GROUPINGS) {
        const seen = await watchGrouping(page);
        await groupBy(page, name).click();
        await expect(rows(page).getByRole('listitem')).not.toHaveCount(0);
        await nextFrames(page);
        const {moved, ...shown} = await seen();
        expect(moved, name).toBeLessThan(1);
        expect(shown, name).toEqual({greys: [], purchases: [3]});
      }
    });

  test(`at ${width} x ${height}, a slow grouping turns grey with what stands below it, and the tabs stay still until its rows are there`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    (await answered(page, 500)).release();
    await openScrolledToTabs(page, bankData);
    for (const [name, rows] of GROUPINGS) {
      const seen = await watchGrouping(page);
      await groupBy(page, name).click();
      await expect(groupBy(page, name)).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByText(`Loading spending by ${name.toLowerCase()}`)).toBeAttached();
      await expect(oneOffs(page)).toHaveCount(0);
      await expect(rows(page).getByRole('listitem')).not.toHaveCount(0);
      await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
      await nextFrames(page);
      expect((await seen()).moved, name).toBeLessThan(1);
    }
  });

  test(`at ${width} x ${height}, a grouping that fails says so with the tabs still, and the lists below keep their rows`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    for (const read of ['**/merchants/ranking?**', '**/tags/spending?**'])
      await rateLimited(page, read);
    await openScrolledToTabs(page, bankData);
    for (const [name] of GROUPINGS) {
      const seen = await watchGrouping(page);
      await groupBy(page, name).click();
      await expect(page.getByText(`Couldn't load your ${name.toLowerCase()}s`)).toBeVisible();
      await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
      await nextFrames(page);
      expect((await seen()).moved, name).toBeLessThan(1);
    }
  });
}

test('on a phone, another grouping shows at once while a list below it still loads', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const release = await holdRequests(page, '**/bank-transactions/one-off-purchases?**');
  try {
    await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01');
    await expect(categoryRows(page)).not.toHaveCount(0);
    await groupBy(page, 'Merchant').click();
    await expect(byMerchant(page).getByRole('listitem')).not.toHaveCount(0, {timeout: 1000});
  } finally {
    release();
  }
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

async function openUnevenPeriods(page: Page, bankData: BankData) {
  await page.clock.install({time: HOME_NOW});
  const purchases = [
    paid('2026-04-20', '-1500.00', 'Example Boat', 'SHOPPING'),
    paid('2026-10-20', '-1500.00', 'Example Piano', 'SHOPPING'),
    paid('2026-11-04', '-1500.00', 'Example Sofa', 'SHOPPING'),
  ];
  await bankData(withRows(tagSpendingBankData(), ...purchases));
  await recordPlaces(page);
  (
    await staggerHome(page, [
      ['**/bank-transactions/one-off-purchases?**', 50],
      ['**/recurring-series/changes?**', 100],
      ['**/bank-transactions/period-spending?**', 500],
      ['**/tags/spending?**', 700],
    ])
  ).release();
  return async () => {
    await expect(oneOffs(page).getByRole('listitem')).not.toHaveCount(0);
    await expectLoaded(page);
    return movedPlaces(page);
  };
}

for (const {width, height} of [
  {width: 390, height: 844},
  {width: 768, height: 1024},
]) {
  for (const by of ['category', 'tag'])
    test(`at ${width} x ${height} nothing readable by ${by} moves when the period seen last was longer, shorter or empty`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height});
      const movedOnceLoaded = await openUnevenPeriods(page, bankData);
      for (const month of ['2026-10', '2026-11', '2026-04', '2026-10']) {
        await page.goto(`/trends?period=${month}-01&by=${by}`);
        expect(await movedOnceLoaded(), month).toEqual([]);
      }
    });

  test(`at ${width} x ${height} nothing readable moves when the page loads again with the full list open`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height});
    const movedOnceLoaded = await openUnevenPeriods(page, bankData);
    await page.goto('/trends?period=2026-10-01&by=tag');
    await byTag(page).getByRole('button', {name: 'All 12 tags'}).click();
    await expect(byTag(page).getByRole('listitem')).toHaveCount(12);
    await page.reload();
    expect(await movedOnceLoaded()).toEqual([]);
    await expect(byTag(page).getByRole('listitem')).toHaveCount(12);
  });
}
