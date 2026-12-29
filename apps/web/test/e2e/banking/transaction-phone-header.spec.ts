import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {
  bulkEditing,
  expect,
  filterPanel,
  rowParts,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {
  allOf,
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {uncategorizedChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 390, height: 844}, hasTouch: true});

async function openHistory(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await bankData({accounts: [{transactions: history()}]});
  const lists = recordQueries(page, /\/bank-transactions$/);
  await page.clock.setFixedTime(TODAY);
  await page.goto('/transactions');
  await expect(transactionList(page).rows).toHaveCount(50);
  return lists;
}

test('the search box shows its whole focus outline, and turning the phone keeps what is being typed', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const {search, title} = transactionList(page);
  await search.tap();
  await expect(search).toBeFocused();
  const outline = await search.locator('xpath=ancestor::label').evaluate((field) => {
    const {outlineWidth, outlineOffset, outlineStyle} = getComputedStyle(field);
    const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
    const box = field.getBoundingClientRect();
    const page = field.closest('[data-page-scroller]')!.getBoundingClientRect();
    return {
      style: outlineStyle,
      above: box.top - reach - page.top,
      left: box.left - reach - page.left,
    };
  });
  expect(outline.style).toBe('solid');
  expect(outline.above).toBeGreaterThanOrEqual(0);
  expect(outline.left).toBeGreaterThanOrEqual(0);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  await search.pressSequentially('rai');
  await page.setViewportSize({width: 844, height: 390});
  await expect(search).toHaveValue('rai');
  await expect(search).toBeFocused();
  await page.clock.resume();
  await page.setViewportSize({width: 390, height: 844});
  await expect(title).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('rai');
});

test('a row held while the search box has focus starts picking, and Cancel selection gives the search line back with the search in force', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
  const lists = await openHistory(page, bankData);
  const list = transactionList(page);
  await list.search.tap();
  await page.keyboard.type('Shop');
  await expect.poll(() => lists.last()?.get('filter[search]')).toBe('Shop');
  await expect(list.search).toBeFocused();

  const cdp = await page.context().newCDPSession(page);
  const held = await boxOf(rowParts(list.rows.nth(1)).open);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      {x: Math.round(held.x + held.width / 2), y: Math.round(held.y + held.height / 2)},
    ],
  });
  await expect(rowParts(list.rows.nth(1)).select).toBeChecked();
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  const {count, cancel} = bulkEditing(page);
  await expect(count).toHaveText('1 selected');
  const isInert = () => list.search.evaluate((field) => field.closest('[inert]') !== null);
  expect(await isInert()).toBe(true);
  await cancel.tap();
  await expect.poll(isInert).toBe(false);
  await expect(list.search).toHaveValue('Shop');
  await expect(list.filters).toBeVisible();
  await expect(page).toHaveURL(/search=Shop/);
  expect(lists.last()?.get('filter[search]')).toBe('Shop');
});

test('the header holds the title and More on one line, with the search and Filters on the line under it, all in reach of a thumb', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const list = transactionList(page);
  const [titleBox, more, search, filters, count] = await Promise.all(
    [
      list.title,
      list.more,
      list.search.locator('xpath=ancestor::label'),
      list.filters,
      uncategorizedChip(page),
    ].map(boxOf),
  );
  for (const target of [more, search, filters])
    expect(target.height, 'a touch target').toBeGreaterThanOrEqual(44);
  expect(more.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
  expect(Math.abs(more.y + more.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(
    titleBox.height / 2,
  );
  expect(more.x + more.width).toBeLessThanOrEqual(390);
  expect(search.y).toBeGreaterThanOrEqual(more.y + more.height - 1);
  expect(Math.abs(search.y + search.height / 2 - filters.y - filters.height / 2)).toBeLessThan(1);
  expect(filters.x).toBeGreaterThanOrEqual(search.x + search.width);
  expect(filters.x + filters.width).toBeLessThanOrEqual(390);
  expect(await list.title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  expect(count.y).toBeGreaterThanOrEqual(search.y + search.height);

  await page.setViewportSize({width: 320, height: 844});
  await atLargeText(page, async () => {
    const [narrowTitle, narrowMore] = await Promise.all([list.title, list.more].map(boxOf));
    expect(narrowMore.x, 'at 320px and 150% text').toBeGreaterThanOrEqual(
      narrowTitle.x + narrowTitle.width,
    );
    expect(narrowMore.y).toBeLessThan(narrowTitle.y + narrowTitle.height / 2);
  });
});

test('a typed search stays in force and in its box once the box loses focus, and emptying the box clears it', async ({
  page,
  bankData,
}) => {
  const lists = await openHistory(page, bankData);
  const {search, title, more, rows} = transactionList(page);
  await search.tap();
  await expect(search).toBeFocused();
  await expect(title).toBeVisible();
  await expect(more).toBeVisible();
  await page.keyboard.type('Shop 12');
  await expect.poll(() => lists.last()?.get('filter[search]')).toBe('Shop 12');
  await search.blur();
  await expect(search).toHaveValue('Shop 12');
  await expect(rows).toHaveCount(2);
  await search.fill('');
  await expect(page).not.toHaveURL(/search=/);
  await expect(rows).toHaveCount(50);
});

test('Escape before a search is sent empties the box and leaves the address without it', async ({
  page,
  bankData,
}) => {
  const lists = await openHistory(page, bankData);
  const {search, rows} = transactionList(page);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  await search.tap();
  await page.keyboard.type('Shop 3');
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await page.clock.resume();
  await search.blur();
  await expect(search).toHaveValue('');
  await expect(rows).toHaveCount(50);
  await expect(page).not.toHaveURL(/search=/);
  expect(lists.all.some((params) => params.has('filter[search]'))).toBe(false);
});

// Safari: leaves focus in the field when a button is tapped, so the field blurs to nothing before the click lands.
async function tapLeavingFocus(button: Locator) {
  await button.evaluate((element) => {
    for (const type of ['pointerdown', 'pointerup'])
      element.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch'}));
    (document.activeElement as HTMLElement).blur();
  });
  await expect(button).toBeVisible();
  await button.dispatchEvent('click');
}

test('on a touch phone, Clear search and filters empties the search even when the tap leaves focus in the field', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const {search, clearSearchAndFilters, rows} = transactionList(page);
  await search.tap();
  await page.keyboard.type('bakery');
  await expect(page).toHaveURL(/search=bakery/);
  await tapLeavingFocus(clearSearchAndFilters);
  await expect(search).toHaveValue('');
  await expect(page).not.toHaveURL(/search=/);
  await expect(rows).toHaveCount(50);
});

test('on a touch phone, Filters opens over a typed search even when the tap leaves focus in the field, and keeps the search', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  const {search, filters} = transactionList(page);
  await search.fill('Shop 12');
  await expect(page).toHaveURL(/search=Shop/);
  await tapLeavingFocus(filters);
  const sheet = filterPanel(page);
  await expect(sheet.show).toHaveText('Show 2 transactions');
  await sheet.close();
  await expect(search).toHaveValue('Shop 12');
  await expect(page).toHaveURL(/search=Shop/);
});

test('More lists Sort by with the order in force, Select transactions, Export this view, Categories and Tags as 44px items', async ({
  page,
  bankData,
}) => {
  await openHistory(page, bankData);
  await transactionList(page).more.tap();
  const {menu, select} = transactionsMenu(page);
  const items = menu.locator('[data-option]');
  await expect(items).toHaveText([
    'Sort byNewest first',
    'Select transactions',
    'Export this view',
    'Categories',
    'Tags',
  ]);
  await animationsSettled(menu);
  for (const item of await allOf(items))
    expect((await boxOf(item)).height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);
  await select.tap();
  await expect(menu).toBeHidden();
  await expect(bulkEditing(page).count).toHaveText('0 selected');
  await expect(bulkEditing(page).cancel).toBeFocused();
});
