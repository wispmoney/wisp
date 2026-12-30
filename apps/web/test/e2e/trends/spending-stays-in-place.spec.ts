import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {
  periodListsBankData,
  shopName,
  shopsBankData,
  tagSpendingBankData,
  withRows,
} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {holdRequests, rateLimited, staggerHome} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  boxOf,
  expectLoaded,
  layoutShifts,
  pageScroller,
  setTextSize,
  wheelPage,
} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {
  type BankData,
  byMerchant,
  byTag,
  categoryRows,
  groupBy,
  openTrends,
  spent,
  spentFigure,
  watchGrouping,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const views = (page: Page) => page.getByRole('main').getByRole('tablist').first();

for (const {width, by, count} of [
  {width: 1440, by: 'category', count: 5},
  {width: 390, by: 'category', count: 5},
  {width: 1440, by: 'merchant', count: 7},
  {width: 390, by: 'merchant', count: 7},
  {width: 1440, by: 'tag', count: 2},
  {width: 390, by: 'tag', count: 2},
])
  test(`at ${width}px the next visit by ${by} shows the headings at once, and nothing readable moves when its answers come`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const grouped = page.getByRole('region', {name: `By ${by}`});
    const list = grouped.getByRole('listitem');
    await openTrends(page, bankData, periodListsBankData(), `/trends?period=2026-03-01&by=${by}`);
    await expect(list).toHaveCount(count);
    await expect(views(page)).toBeVisible();
    await expectLoaded(page);
    const places = async () => {
      const [list, heading, tabs] = await Promise.all([
        boxOf(grouped),
        boxOf(grouped.getByRole('heading')),
        boxOf(views(page)),
      ]);
      return {height: list.height, tops: [heading.y, tabs.y]};
    };
    const loaded = await places();
    await recordPlaces(page);

    const releases: (() => void)[] = [];
    for (const read of [
      '**/bank-transactions/period-spending?**',
      '**/merchants/ranking?**',
      '**/tags/spending?**',
    ])
      releases.push(await holdRequests(page, read));
    try {
      await page.reload();
      await expect(page.getByText(`Loading spending by ${by}`)).toBeAttached();
      expect(layoutShifts(loaded.tops, (await places()).tops)).toEqual([]);
    } finally {
      for (const release of releases) release();
    }
    await expect(list).toHaveCount(count);
    await expectLoaded(page);
    expect(layoutShifts(loaded, await places())).toEqual([]);
    expect(await movedPlaces(page)).toEqual([]);
  });

const answered = (page: Page, delay: number) =>
  staggerHome(page, [
    ['**/merchants/ranking?**', delay],
    ['**/tags/spending?**', delay],
  ]);

// Playwright: scrolls a target out of the page's scroll padding before it clicks.
const CLEAR_OF_FOCUS_ROOM = 19;

async function openScrolledToTabs(page: Page, bankData: BankData) {
  await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01');
  await expect(categoryRows(page)).not.toHaveCount(0);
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
  {width: 390, height: 600},
  {width: 768, height: 640},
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
        expect(shown, name).toEqual({greys: []});
      }
    });

  test(`at ${width} x ${height}, a slow grouping turns grey, and the tabs stay still until its rows are there`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    const releases = {
      Merchant: await holdRequests(page, '**/merchants/ranking?**'),
      Tag: await holdRequests(page, '**/tags/spending?**'),
    };
    await openScrolledToTabs(page, bankData);
    for (const [name, rows] of GROUPINGS) {
      const seen = await watchGrouping(page);
      await groupBy(page, name).click();
      await expect(groupBy(page, name)).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByText(`Loading spending by ${name.toLowerCase()}`)).toBeAttached();
      releases[name]();
      await expect(rows(page).getByRole('listitem')).not.toHaveCount(0);
      await nextFrames(page);
      expect((await seen()).moved, name).toBeLessThan(1);
    }
  });

  test(`at ${width} x ${height}, a grouping that fails says so with the tabs still`, async ({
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
      await nextFrames(page);
      expect((await seen()).moved, name).toBeLessThan(1);
    }
  });

  test(`at ${width} x ${height}, stepping to a shorter month and back leaves the tabs where they are on a scrolled page`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    await openScrolledToTabs(page, bankData);
    for (const [step, month] of [
      ['Next month', 'November 2026'],
      ['Previous month', 'October 2026'],
    ]) {
      const button = await boxOf(page.getByRole('button', {name: step}));
      const seen = await watchGrouping(page);
      // Playwright: click() on a button in the pinned header scrolls the page first.
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      await expect(spentFigure(page, month)).toBeVisible();
      await expectLoaded(page);
      await nextFrames(page);
      expect((await seen()).moved, month).toBeLessThan(1);
    }
  });
}

const manyPayers = () =>
  withRows(
    shopsBankData(),
    ...Array.from({length: 40}, (_, index) =>
      paid('2026-10-10', '20.00', shopName(index).replace('Shop', 'Payer'), 'INCOME'),
    ),
    paid('2026-09-10', '20.00', 'Example Employer', 'INCOME'),
  );

const manyAccounts = (): TestBankDataRequest => ({
  bankName: 'Example Bank',
  syncedAt: '2026-11-05T11:00:00.000Z',
  accounts: Array.from({length: 30}, (_, index) => ({
    name: `Example Account ${index + 1}`,
    balance: '100.00',
    transactionsFetchedThrough: '2026-11-05',
    transactions: [paid('2026-08-10', '-5.00', 'Example Shop', 'SHOPPING')],
  })),
});

const placeOnPage = (page: Page) =>
  pageScroller(page).evaluate(({scrollTop, scrollHeight}) => ({scrollTop, scrollHeight}));

async function pressInHeader(page: Page, name: string) {
  const button = await boxOf(page.getByRole('button', {name}));
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
}

const headerBottom = async (page: Page) => {
  const header = await boxOf(page.locator('[data-opener-part="header"]'));
  return header.y + header.height;
};

const BY_MERCHANT = {
  address: 'by=merchant',
  data: shopsBankData,
  held: '**/merchants/ranking?**',
  loading: 'Loading spending by merchant',
  region: 'By merchant',
  start: (page: Page) => page.getByRole('tablist', {name: 'Group by'}),
};
const FROM_WHOM = {
  address: 'view=income',
  data: manyPayers,
  held: '**/bank-transactions/breakdown?**',
  loading: 'Loading who paid you',
  region: 'From whom',
  start: (page: Page) => page.getByRole('heading', {name: 'From whom'}),
};

for (const {step, month, rows, list} of [
  {step: 'Previous month', month: 'September 2026', rows: 2, list: BY_MERCHANT},
  {step: 'Next month', month: 'November 2026', rows: 0, list: BY_MERCHANT},
  {step: 'Previous month', month: 'September 2026', rows: 1, list: FROM_WHOM},
])
  test(`deep in ${list.region} on a phone, the page stays while ${month} with ${rows} rows loads, then shows where the list starts and ends where its content does`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 700});
    await openTrends(page, bankData, list.data(), `/trends?period=2026-10-01&${list.address}`);
    const listed = page.getByRole('region', {name: list.region}).getByRole('listitem');
    await expect(listed).not.toHaveCount(0);
    await expectLoaded(page);
    await wheelPage(views(page), 1000);
    const {scrollTop: deep} = await placeOnPage(page);
    expect(deep).toBeGreaterThan(900);

    const release = await holdRequests(page, list.held);
    try {
      await pressInHeader(page, step);
      await expect(page.getByText(list.loading)).toBeAttached();
      await expect(page.getByRole('region', {name: new RegExp(` in ${month}$`)})).toBeVisible();
      await nextFrames(page);
      expect((await placeOnPage(page)).scrollTop).toBe(deep);
    } finally {
      release();
    }
    await expect(listed).toHaveCount(rows);
    await expectLoaded(page);
    await nextFrames(page);
    const start = list.start(page);
    await expect(start).toBeInViewport({ratio: 1});
    expect((await boxOf(start)).y).toBeGreaterThanOrEqual((await headerBottom(page)) - 1);
    const {scrollHeight} = await placeOnPage(page);
    await page.reload();
    await expect(listed).toHaveCount(rows);
    await expect(start).toBeVisible();
    await expectLoaded(page);
    expect((await placeOnPage(page)).scrollHeight).toBe(scrollHeight);
  });

test('deep in a list of accounts on a phone, another month of Balance leaves the page where it is, also while it loads', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await openTrends(page, bankData, manyAccounts(), '/trends?period=2026-10-01&view=balance');
  const listed = page.getByRole('region', {name: 'By account'}).getByRole('listitem');
  await expect(listed).toHaveCount(30);
  await expectLoaded(page);
  await wheelPage(views(page), 1000);
  const {scrollTop: deep} = await placeOnPage(page);
  expect(deep).toBeGreaterThan(900);
  const release = await holdRequests(page, '**/bank-transactions/balance-trend?**');
  try {
    await pressInHeader(page, 'Previous month');
    await expect(page.getByText('Loading your accounts')).toBeAttached();
    await nextFrames(page);
    expect((await placeOnPage(page)).scrollTop).toBe(deep);
  } finally {
    release();
  }
  await expect(listed).toHaveCount(30);
  await expectLoaded(page);
  expect((await placeOnPage(page)).scrollTop).toBe(deep);
});

test('on a phone, tabs just behind the pinned header come out from under it in a month without payments', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const listed = byMerchant(page).getByRole('listitem');
  await expect(listed).not.toHaveCount(0);
  await expectLoaded(page);
  const tabs = page.getByRole('tablist', {name: 'Group by'});
  const hidden = async () => (await headerBottom(page)) - (await boxOf(tabs)).y;
  const start = await hidden();
  // WebKit: scrolls by whole pixels.
  const justBehind = Math.ceil(6 - start);
  await wheelPage(views(page), justBehind);
  expect(await hidden()).toBeCloseTo(start + justBehind, 1);
  await pressInHeader(page, 'Next month');
  await expect(listed).toHaveCount(0);
  await expectLoaded(page);
  await nextFrames(page);
  expect(await hidden()).toBeLessThan(1);
});

test('a grouping that failed turns grey while it is read again, without its old message', async ({
  page,
  bankData,
}) => {
  await rateLimited(page, '**/merchants/ranking?**', {times: 1});
  await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01&by=merchant');
  const failure = page.getByText("Couldn't load your merchants");
  await expect(failure).toBeVisible();
  await groupBy(page, 'Category').click();
  await expect(categoryRows(page)).not.toHaveCount(0);
  const release = await holdRequests(page, '**/merchants/ranking?**');
  try {
    await groupBy(page, 'Merchant').click();
    await expect(page.getByText('Loading spending by merchant')).toBeAttached();
    await expect(failure).toHaveCount(0);
  } finally {
    release();
  }
  await expect(byMerchant(page).getByRole('listitem')).not.toHaveCount(0);
});

test('on a phone, going back by keyboard keeps each control clear of the pinned header', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 640});
  await setTextSize(page, '150%');
  await openTrends(page, bankData, periodListsBankData(), '/trends?period=2026-03-01&by=merchant');
  const merchants = byMerchant(page).getByRole('listitem');
  await expect(merchants).toHaveCount(7);
  await expectLoaded(page);
  await merchants.last().getByRole('link').focus();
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
  expect(covered).toHaveLength(9);
  expect(covered.filter((by) => by > 0)).toEqual([]);
});

async function openUnevenPeriods(page: Page, bankData: BankData) {
  await page.clock.install({time: HOME_NOW});
  await bankData(tagSpendingBankData());
  await recordPlaces(page);
  (
    await staggerHome(page, [
      ['**/bank-transactions/period-spending?**', 500],
      ['**/tags/spending?**', 700],
    ])
  ).release();
  return async () => {
    await expect(views(page)).toBeVisible();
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
}
