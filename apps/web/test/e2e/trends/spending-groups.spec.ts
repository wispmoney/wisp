import type {Locator, Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {
  SHOP_COUNT,
  TRIP,
  exampleTag,
  periodListsBankData,
  shopName,
  shopsBankData,
  tagSpendingBankData,
  tagged,
  withRows,
  withTripInMarch,
} from '../../data/spending-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  atLargeText,
  boxOf,
  expectLoaded,
  pageScrollSettled,
  pageScroller,
  setTextSize,
  watchRows,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {
  byMerchant,
  byTag,
  categoryRows,
  groupBy,
  openTrends,
  pickComparison,
  spent,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const GIFT = {name: 'Example gift', color: 'teal'} as const;
const WORK = {name: 'Work', color: 'teal'} as const;
const taggedLine = (page: Page) => byTag(page).getByRole('paragraph').filter({hasText: ' tagged'});

test('grouping by merchant stays in the address and lists the merchants by share against the chosen comparison, and Category and Back switch between groupings', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01');
  await expect(page.getByRole('tablist', {name: 'Group by'}).getByRole('tab')).toHaveText([
    'Category',
    'Merchant',
  ]);
  await groupBy(page, 'Merchant').click();
  await expect(page).toHaveURL('/trends?period=2026-10-01&by=merchant');

  const list = byMerchant(page).getByRole('listitem');
  await expect(list).toHaveCount(10);
  await expect(list.nth(0)).toHaveText(`${shopName(0)}12%€400.00+€100.00`);
  await expect(list.nth(1)).toHaveText(`${shopName(1)}12%€380.00New`);
  await expect(list.nth(2)).toHaveText(`${shopName(2)}11%€360.00`);
  await pickComparison(page, 'Previous month');
  await expect(list.nth(0)).toHaveText(`${shopName(0)}12%€400.00−€100.00`);
  await pickComparison(page, 'Usual month');
  await expect(page).toHaveURL('/trends?period=2026-10-01&by=merchant');

  await groupBy(page, 'Category').click();
  await expect(page).toHaveURL('/trends?period=2026-10-01');
  await expect(categoryRows(page).first()).toContainText('Shopping');
  await page.goBack();
  await expect(list.first()).toContainText(shopName(0));
});

test('All merchants lists every merchant in place, keeping the first ten where they were and focus on the eleventh, and stays open for another comparison', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  const all = byMerchant(page).getByRole('button', {name: `All ${SHOP_COUNT} merchants`});
  const before = await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))]);
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(SHOP_COUNT);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  expect(await Promise.all([boxOf(list.nth(0)), boxOf(list.nth(9))])).toEqual(before);
  await expect(list.last()).toContainText(/^Example \w+ Shop<1%€1.00New$/);
  await expect(all).toHaveCount(0);
  await expect(page).toHaveURL('/trends?period=2026-10-01&by=merchant');

  await pickComparison(page, 'Previous month');
  await expect(page).toHaveURL(/compare=previous/);
  await expect(list).toHaveCount(SHOP_COUNT);
});

test('each grouping and each period starts with ten rows, and Back returns to the full list that was open', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const each = Array.from({length: 12}, (_, index) => index);
  const data = withRows(
    shopsBankData(),
    ...each.flatMap((index) =>
      ['2026-09-10', '2026-10-10'].map((date) =>
        tagged(paid(date, '-5.00', `Example Stand ${index}`, 'SHOPPING'), exampleTag(index)),
      ),
    ),
  );
  await openTrends(page, bankData, data, '/trends?period=2026-10-01&by=merchant');
  const merchants = byMerchant(page).getByRole('listitem');
  const tags = byTag(page).getByRole('listitem');
  await byMerchant(page)
    .getByRole('button', {name: `All ${SHOP_COUNT + 12} merchants`})
    .click();
  await expect(merchants).toHaveCount(SHOP_COUNT + 12);

  await groupBy(page, 'Tag').click();
  await expect(tags).toHaveCount(10);
  await expect(byTag(page).getByRole('button', {name: 'All 12 tags'})).toBeVisible();
  await page.goBack();
  await expect(merchants).toHaveCount(SHOP_COUNT + 12);

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(byMerchant(page).getByRole('button', {name: 'All 14 merchants'})).toBeVisible();
  await expect(merchants).toHaveCount(10);
  await page.goBack();
  await expect(merchants).toHaveCount(SHOP_COUNT + 12);
});

test('while the merchants load again, their list keeps the room of ten rows and the button for the rest', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  await expect(list).toHaveCount(10);
  const {height} = await boxOf(byMerchant(page));
  const release = await holdRequests(page, '**/merchants/ranking?**');
  try {
    await page.reload();
    await expect(page.getByText('Loading spending by merchant')).toBeAttached();
    expect((await boxOf(byMerchant(page))).height).toBeCloseTo(height, 0);
  } finally {
    release();
  }
  await expect(list).toHaveCount(10);
});

test('a merchant takes the panel, says when it could not load, and closing returns to its row in the full list', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  await byMerchant(page)
    .getByRole('button', {name: `All ${SHOP_COUNT} merchants`})
    .click();
  await expect(list).toHaveCount(SHOP_COUNT);
  await rateLimited(page, /\/merchants\/(?!ranking)[^/?]+(\?|$)/, {
    body: {statusCode: 429, message: 'Too Many Requests'},
  });
  await list.nth(1).getByRole('link').click();
  await expect(page).toHaveURL(/^[^?]+\?period=2026-10-01&by=merchant&merchant=[^&]+$/);
  const details = page.getByRole('complementary', {name: 'Merchant', exact: true});
  await expect(details.getByRole('alert')).toContainText("Couldn't load this merchant");
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(list).toHaveCount(0);
  await details.getByRole('button', {name: 'Close'}).click();
  await expect(page).toHaveURL('/trends?period=2026-10-01&by=merchant');
  await expect(details).toHaveCount(0);
  await expect(list).toHaveCount(SHOP_COUNT);
  await expect(list.nth(1).getByRole('link')).toBeFocused();
  await page.goForward();
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list.nth(1).getByRole('link')).toBeFocused();
});

test('a merchant’s details scroll in the panel while the chart beside them stays', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  await byMerchant(page).getByRole('listitem').first().getByRole('link').click();
  const details = page.getByRole('complementary', {name: 'Merchant', exact: true});
  const transactions = details.getByRole('region', {name: 'Transactions'});
  await expect(transactions).toBeVisible();
  const {chart} = spent(page);
  const chartBefore = await boxOf(chart);
  await details.getByRole('group', {name: 'Merchant details'}).hover();
  await page.mouse.wheel(0, 2000);
  await expect(transactions).toBeInViewport({ratio: 0.5});
  expect(await boxOf(chart)).toEqual(chartBefore);
});

for (const {width, height} of [
  {width: 1440, height: 1000},
  {width: 1000, height: 1000},
  {width: 1440, height: 420},
])
  test(`at ${width} by ${height}px the whole Close button of a merchant’s details is in view and closes them where it is pressed`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
    await byMerchant(page).getByRole('listitem').first().getByRole('link').click();
    const details = page.getByRole('complementary', {name: 'Merchant', exact: true});
    await expect(details.getByRole('region', {name: 'Transactions'})).toBeVisible();
    const close = details.getByRole('button', {name: 'Close merchant'});
    const [button, panel] = [
      await boxOf(close),
      await boxOf(details.getByRole('group', {name: 'Merchant details'})),
    ];
    const OUTLINE = 4;
    expect(button.y - OUTLINE).toBeGreaterThanOrEqual(panel.y);
    expect(button.x + button.width + OUTLINE).toBeLessThanOrEqual(panel.x + panel.width);
    await page.mouse.click(button.x + button.width / 2, button.y + 1);
    await expect(details).toHaveCount(0);
  });

const merchantDetails = (page: Page) =>
  page.getByRole('complementary', {name: 'Merchant', exact: true});

test('Escape puts a picked day away before a second press closes a merchant’s details, and the day stays away', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(
    page,
    bankData,
    shopsBankData(),
    '/trends?period=2026-10-01&by=merchant&day=2026-10-30',
  );
  const first = byMerchant(page).getByRole('listitem').first().getByRole('link');
  const details = merchantDetails(page);
  const {chart, label} = spent(page);
  await expect(label).toHaveText('Spent, to 30 Oct');
  await first.click();
  await expect(details).toBeVisible();
  await expect(label).toHaveText('Spent, to 30 Oct');
  await chart.focus();
  for (let repeat = 0; repeat < 6; repeat++) await page.keyboard.down('Escape');
  await nextFrames(page);
  await expect(label).toHaveText('Spent');
  await expect(details).toBeVisible();
  await page.keyboard.up('Escape');
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(first).toBeFocused();
  await expect(label).toHaveText('Spent');
  await expect(page).toHaveURL('/trends?period=2026-10-01&by=merchant');
});

test('Close keeps the day picked beside a merchant’s details, and Back brings back the day from before them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const first = byMerchant(page).getByRole('listitem').first().getByRole('link');
  const details = merchantDetails(page);
  const {chart, label} = spent(page);
  await first.click();
  await expect(details).toBeVisible();
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(label).toHaveText('Spent, to 30 Oct');
  await details.getByRole('button', {name: 'Close merchant'}).click();
  await expect(details).toHaveCount(0);
  await expect(first).toBeFocused();
  await expect(label).toHaveText('Spent, to 30 Oct');

  await first.click();
  await expect(details).toBeVisible();
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(label).toHaveText('Spent, to 29 Oct');
  await page.goBack();
  await expect(details).toHaveCount(0);
  await expect(label).toHaveText('Spent, to 30 Oct');
});

test('a merchant’s details leave as much room below as above, also with larger text', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  await byMerchant(page).getByRole('listitem').first().getByRole('link').click();
  const details = merchantDetails(page);
  await expect(details.getByRole('region', {name: 'Transactions'})).toBeVisible();
  const room = async () => {
    const [around, panel] = [
      await boxOf(details),
      await boxOf(details.getByRole('group', {name: 'Merchant details'})),
    ];
    const above = await details.evaluate((aside) => parseFloat(getComputedStyle(aside).top));
    return panel.y + panel.height - around.y + 2 * above;
  };
  const usual = await room();
  await atLargeText(page, async () => expect(await room()).toBeCloseTo(usual, 0));
});

const rowsBeside = (page: Page, by: string) => page.getByRole('group', {name: `Spending by ${by}`});

const scrollTop = (scroller: Locator) => scroller.evaluate((one) => Math.round(one.scrollTop));

const cutBy = (frame: Locator, ring: number) =>
  frame.evaluate((within, RING) => {
    const [box, view] = [document.activeElement!, within].map((one) => one.getBoundingClientRect());
    return Math.max(0, view.top + RING - box.top, box.bottom + RING - view.bottom);
  }, ring);

test('by keyboard every tab and row of a breakdown higher than the window is whole', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1000, height: 700});
  await setTextSize(page, '150%');
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const rows = byMerchant(page).getByRole('listitem').getByRole('link');
  await expect(rows).toHaveCount(10);
  await expectLoaded(page);
  const beside = rowsBeside(page, 'merchant');
  const more = byMerchant(page).getByRole('button', {name: `All ${SHOP_COUNT} merchants`});
  await groupBy(page, 'Merchant').focus();
  await page.keyboard.press('Tab');
  await expect(beside).toBeFocused();
  for (let row = 0; row < 10; row++) {
    await page.keyboard.press('Tab');
    await expect(rows.nth(row)).toBeFocused();
    expect(await cutBy(beside, 0), `row ${row + 1}`).toBeLessThan(1);
  }
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  expect(await cutBy(beside, 4), 'the button').toBeLessThan(1);
  expect(await cutBy(pageScroller(page), 0), 'the button, in the window').toBe(0);
});

test('by keyboard the last button of a merchant’s details is whole with its outline', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1000, height: 700});
  await openTrends(page, bankData, periodListsBankData(), '/trends?period=2026-03-01&by=merchant');
  await byMerchant(page).getByRole('listitem').first().getByRole('link').click();
  const details = merchantDetails(page);
  const more = details.getByRole('button', {name: 'Load more'});
  await expect(more).toBeVisible();
  await more.focus();
  expect(await cutBy(details.getByRole('group', {name: 'Merchant details'}), 4)).toBe(0);
});

async function openFullList(page: Page) {
  const list = byMerchant(page).getByRole('listitem');
  await byMerchant(page)
    .getByRole('button', {name: `All ${SHOP_COUNT} merchants`})
    .click();
  await expect(list).toHaveCount(SHOP_COUNT);
  return list;
}

test('while a slow next page loads, the full list and the picked day stay as they are', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  await openFullList(page);
  const {chart, label} = spent(page);
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/day=2026-10-30/);
  const seen = await watchRows(byMerchant(page));
  const release = await holdRequests(page, '**/assets/accounts-*.js');
  try {
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts'})
      .click();
    await expect.poll(() => release.held.length).toBe(1);
    await expect(page).toHaveURL('/accounts');
    await nextFrames(page);
    await expect(label).toHaveText('Spent, to 30 Oct');
    await chart.press('ArrowLeft');
    await expect(label).toHaveText('Spent, to 29 Oct');
    await expect(page).toHaveURL('/accounts');
    expect(await seen()).toEqual([expect.stringMatching(new RegExp(`^${SHOP_COUNT} at `))]);
  } finally {
    release();
  }
  await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  await expect(page).toHaveURL('/accounts');
});

test('a merchant opened while a slow next page loads closes onto the full list it was opened from', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = await openFullList(page);
  const release = await holdRequests(page, '**/assets/accounts-*.js');
  try {
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts'})
      .click();
    await expect.poll(() => release.held.length).toBe(1);
    await list.first().getByRole('link').click();
    const details = merchantDetails(page);
    await expect(details).toBeVisible();
    await details.getByRole('button', {name: 'Close merchant'}).click();
    await expect(details).toHaveCount(0);
    await expect(list).toHaveCount(SHOP_COUNT);
  } finally {
    release();
  }
});

for (const [width, height, text] of [
  [1440, 720, '100%'],
  [1000, 700, '100%'],
  [1000, 700, '150%'],
] as const)
  test(`at ${width} x ${height} and ${text} text the tabs stay where they are on a scrolled page while the groupings change, and the last row can be reached beside them`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    await setTextSize(page, text);
    await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01');
    await expect(categoryRows(page).first()).toBeVisible();
    await expectLoaded(page);
    await spent(page).label.hover();
    await page.mouse.wheel(0, 4000);
    await pageScrollSettled(page);
    const pageTop = await scrollTop(pageScroller(page));
    const tabs = page.getByRole('tablist', {name: 'Group by'});
    const {y} = await boxOf(tabs);
    for (const [name, region] of [
      ['Merchant', byMerchant(page)],
      ['Tag', byTag(page)],
    ] as const) {
      await groupBy(page, name).click();
      const more = region.getByRole('button', {name: /^All /});
      await expect(more).toBeVisible();
      expect((await boxOf(tabs)).y, name).toBeCloseTo(y, 0);
      await region.getByRole('listitem').first().hover();
      await page.mouse.wheel(0, 900);
      await expect(more).toBeInViewport({ratio: 1});
      expect((await boxOf(tabs)).y, `${name}, scrolled to its end`).toBeCloseTo(y, 0);
      expect(await scrollTop(pageScroller(page))).toBe(pageTop);
      await groupBy(page, 'Category').click();
      await expect(categoryRows(page).first()).toBeInViewport({ratio: 1});
      expect((await boxOf(tabs)).y, `Category after ${name}`).toBeCloseTo(y, 0);
    }
  });

test('the wheel over a side panel whose rows all fit scrolls the page', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 720});
  await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01');
  await expectLoaded(page);
  await categoryRows(page).first().hover();
  await page.mouse.wheel(0, 60);
  await expect.poll(() => scrollTop(pageScroller(page))).toBe(60);
});

test('Settings over the page leaves the full list open behind it and after it closes', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  await openFullList(page);
  const seen = await watchRows(byMerchant(page));
  await page.getByRole('link', {name: 'Settings', exact: true}).click();
  const settings = page.getByRole('dialog', {name: 'Settings'});
  await expect(settings).toBeVisible();
  await nextFrames(page);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await nextFrames(page);
  expect(await seen()).toEqual([expect.stringMatching(new RegExp(`^${SHOP_COUNT} at `))]);
});

test('Close keeps the place in the full list, also with another day picked meanwhile', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 700});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = await openFullList(page);
  await list.first().hover();
  await page.mouse.wheel(0, 900);
  const row = list.nth(20).getByRole('link');
  await row.hover();
  const before = await scrollTop(rowsBeside(page, 'merchant'));
  expect(before).toBeGreaterThan(0);
  await row.click();
  const details = merchantDetails(page);
  await expect(details).toBeVisible();
  await spent(page).chart.press('ArrowLeft');
  await expect(page).toHaveURL(/day=2026-10-30/);
  await details.getByRole('button', {name: 'Close merchant'}).click();
  await expect(row).toBeFocused();
  await expect(spent(page).label).toHaveText('Spent, to 30 Oct');
  expect(await scrollTop(rowsBeside(page, 'merchant'))).toBe(before);
});

test('Back from a tag’s transactions returns to the full list, where it was, with focus on that tag', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 600});
  await openTrends(page, bankData, tagSpendingBankData(), '/trends?period=2026-10-01&by=tag');
  const list = byTag(page).getByRole('listitem');
  await byTag(page).getByRole('button', {name: 'All 12 tags'}).click();
  await expect(list).toHaveCount(12);
  const eleventh = list.nth(10).getByRole('link');
  await list.first().hover();
  await page.mouse.wheel(0, 300);
  await eleventh.hover();
  const before = await scrollTop(rowsBeside(page, 'tag'));
  expect(before).toBeGreaterThan(0);
  await eleventh.click();
  await expect(page).toHaveURL(/\/transactions\?/);
  await page.goBack();
  await expect(list).toHaveCount(12);
  await expect(eleventh).toBeFocused();
  expect(await scrollTop(rowsBeside(page, 'tag'))).toBe(before);

  await page.goto('/');
  await page.goto('/trends?period=2026-10-01&by=tag');
  await expect(list).toHaveCount(10);
});

test('on a phone, Back from a one-off purchase returns to it under the full list of merchants, also after a merchant was opened', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openTrends(page, bankData, shopsBankData(), '/trends?period=2026-10-01&by=merchant');
  const list = byMerchant(page).getByRole('listitem');
  await byMerchant(page)
    .getByRole('button', {name: `All ${SHOP_COUNT} merchants`})
    .click();
  await expect(list).toHaveCount(SHOP_COUNT);
  await list.nth(20).getByRole('link').click();
  const details = page.getByRole('dialog', {name: 'Merchant', exact: true});
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(list).toHaveCount(SHOP_COUNT);

  const purchase = page
    .getByRole('region', {name: 'One-off purchases'})
    .getByRole('listitem')
    .first()
    .getByRole('link');
  await list.first().hover();
  await page.mouse.wheel(0, 20_000);
  await purchase.hover();
  const before = await scrollTop(pageScroller(page));
  await purchase.click();
  await expect(page).toHaveURL(/\/transactions/);
  await page.goBack();
  await expect(list).toHaveCount(SHOP_COUNT);
  await expect(purchase).toBeFocused();
  expect(await scrollTop(pageScroller(page))).toBe(before);
});

test('grouping by tag shows how much of the period is tagged and each tag’s share and change, and opens a tag’s transactions in the period', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openTrends(page, bankData, tagSpendingBankData(), '/trends');
  await groupBy(page, 'Tag').click();
  await expect(page).toHaveURL('/trends?by=tag');
  const list = byTag(page).getByRole('listitem');
  await expect(list).toHaveText(['Lisbon trip20%€240.00+€150.00']);
  await expect(taggedLine(page)).toHaveText('€240.00 tagged · 20% of your spending');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(taggedLine(page)).toHaveText('€700.00 tagged · 26% of your spending');
  await expect(list).toHaveCount(10);
  const all = byTag(page).getByRole('button', {name: 'All 12 tags'});
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(12);
  await expect(list.nth(10).getByRole('link')).toBeFocused();
  await expect(list.last()).toHaveText('Example tag 12-€40.00New');

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(list).toHaveText(['Lisbon trip4%€90.00+€30.00']);
  await page.goBack();
  await page.goBack();

  const listed = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/bank-transactions') &&
      new URL(request.url()).searchParams.has('filter[tagIds][]'),
  );
  await byTag(page).getByRole('link').click();
  const filter = new URL((await listed).url()).searchParams;
  expect(filter.getAll('filter[tagIds][]')).toHaveLength(1);
  expect(filter.get('filter[date][from]')).toBe('2026-11-01');
  expect(filter.get('filter[date][to]')).toBe('2026-11-05');
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(transactionList(page).rows).toContainText('Example Hotel');
});

test('the line above the tags counts a payment once, whatever tags it has and a refund cancels out', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    tagged(paid('2026-11-02', '-240.00', 'Example Hotel', 'TRAVEL'), TRIP, GIFT),
    tagged(paid('2026-11-03', '240.00', 'Example Return', 'REFUND'), GIFT),
  );
  await openTrends(page, bankData, data, '/trends?by=tag');
  await expect(byTag(page).getByRole('listitem')).toHaveText([/^Lisbon trip17%€240.00/]);
  await expect(taggedLine(page)).toHaveText('€0.00 tagged');
});

test('the line above the tags stands alone when one refund cancels every tag out', async ({
  page,
  bankData,
}) => {
  const data = withRows(
    cashFlowBankData(),
    tagged(paid('2026-11-02', '-60.00', 'Example Hotel', 'TRAVEL'), TRIP),
    tagged(paid('2026-11-02', '-60.00', 'Example Florist', 'GIFTS_AND_DONATIONS'), GIFT),
    tagged(paid('2026-11-03', '60.00', 'Example Return', 'REFUND'), TRIP, GIFT),
  );
  await openTrends(page, bankData, data, '/trends?by=tag');
  await expect(taggedLine(page)).toHaveText('€60.00 tagged · 5% of your spending');
  await expect(byTag(page).getByRole('listitem')).toHaveCount(0);
});

test('when the period’s spending can’t be read, the tags show their amounts without shares', async ({
  page,
  bankData,
}) => {
  await bankData(tagSpendingBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await rateLimited(page, '**/bank-transactions/period-spending?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
  });
  await page.goto('/trends?by=tag');
  await expect(byTag(page).getByRole('listitem')).toHaveText(['Lisbon trip€240.00']);
  await expect(taggedLine(page)).toHaveText('€240.00 tagged');
});

test('a month of refunds only shows what is tagged without a share', async ({page, bankData}) => {
  const data = withRows(
    cashFlowBankData({spending: (month) => (month === '2026-11' ? {} : {GROCERIES: 500})}),
    tagged(paid('2026-11-02', '110.00', 'Example Return', 'REFUND'), TRIP),
    tagged(paid('2026-11-03', '40.00', 'Example Return', 'REFUND'), WORK),
  );
  await openTrends(page, bankData, data, '/trends?by=tag');
  await expect(byTag(page).getByRole('listitem')).toHaveCount(2);
  await expect(taggedLine(page)).toHaveText('-€150.00 tagged');
});

test('the tags wait for the period’s spending, which their shares are measured against', async ({
  page,
  bankData,
}) => {
  await bankData(tagSpendingBankData());
  await page.clock.setFixedTime(HOME_NOW);
  const release = await holdRequests(page, '**/bank-transactions/period-spending?**');
  const tags = page.waitForResponse('**/tags/spending?**');
  try {
    await page.goto('/trends?by=tag');
    await (await tags).finished();
    await expect(page.getByText('Loading spending by tag')).toBeVisible();
    await expect(byTag(page)).not.toContainText('Lisbon trip');
  } finally {
    release();
  }
  await expect(byTag(page).getByRole('listitem')).toHaveText(['Lisbon trip20%€240.00+€150.00']);
});

for (const {by, read, section, shows} of [
  {by: 'merchant', read: '**/merchants/ranking?**', section: byMerchant, shows: 'Example Landlord'},
  {
    by: 'tag',
    read: '**/tags/spending?**',
    section: byTag,
    shows: 'No tagged spending in this period.',
  },
])
  test(`spending by ${by} that fails to load says so and loads again on request`, async ({
    page,
    bankData,
  }) => {
    await bankData(withTripInMarch());
    await page.clock.setFixedTime(HOME_NOW);
    let failing = true;
    await rateLimited(page, read, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await page.goto(`/trends?period=2026-10-01&by=${by}`);
    await expect(section(page).getByRole('alert')).toContainText(`Couldn't load your ${by}s`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load your ${by}s`))).toBe(1);
    failing = false;
    await section(page).getByRole('button', {name: 'Try again'}).click();
    await expect(section(page).getByRole('alert')).toHaveCount(0);
    await expect(section(page)).toContainText(shows);
  });
