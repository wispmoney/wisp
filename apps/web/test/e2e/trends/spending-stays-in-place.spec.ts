import type {Page} from '@playwright/test';

import {HOME_NOW} from '../../data/home-bank-data.data';
import {
  periodListsBankData,
  shopsBankData,
  tagSpendingBankData,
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
    (await answered(page, 500)).release();
    await openScrolledToTabs(page, bankData);
    for (const [name, rows] of GROUPINGS) {
      const seen = await watchGrouping(page);
      await groupBy(page, name).click();
      await expect(groupBy(page, name)).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByText(`Loading spending by ${name.toLowerCase()}`)).toBeAttached();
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

for (const {step, month, merchants} of [
  {step: 'Previous month', month: 'September 2026', merchants: 2},
  {step: 'Next month', month: 'November 2026', merchants: 0},
])
  test(`deep in a long list on a phone, the page stays while ${month} with ${merchants} merchants loads, then shows its tabs and ends where its content does`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 700});
    await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
    const listed = byMerchant(page).getByRole('listitem');
    await expect(listed).not.toHaveCount(0);
    await expectLoaded(page);
    await wheelPage(spent(page).label, 2000);
    const scroller = pageScroller(page);
    const scrolled = () => scroller.evaluate(({scrollTop}) => scrollTop);
    const length = () => scroller.evaluate(({scrollHeight}) => scrollHeight);
    const deep = await scrolled();
    expect(deep).toBeGreaterThan(1500);

    const release = await holdRequests(page, '**/merchants/ranking?**');
    const button = await boxOf(page.getByRole('button', {name: step}));
    try {
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      await expect(page.getByText('Loading spending by merchant')).toBeAttached();
      expect(await scrolled()).toBe(deep);
    } finally {
      release();
    }
    await expect(listed).toHaveCount(merchants);
    await expectLoaded(page);
    await nextFrames(page);
    const tabs = page.getByRole('tablist', {name: 'Group by'});
    const header = await boxOf(page.locator('[data-opener-part="header"]'));
    await expect(tabs).toBeInViewport({ratio: 1});
    expect((await boxOf(tabs)).y).toBeGreaterThanOrEqual(header.y + header.height);
    const kept = await length();
    await page.reload();
    await expect(listed).toHaveCount(merchants);
    await expect(tabs).toBeVisible();
    await expectLoaded(page);
    expect(kept).toBe(await length());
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
