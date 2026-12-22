import type {Locator, Page} from '@playwright/test';
import type {
  MerchantGroupsResponse,
  RecurringSeriesLists,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {TODAY, history, shopRow} from '../../data/test-bank-data.data';
import {API_URL, expect, filterPanel, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  SEARCH_LINE,
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  isRound,
  searchLine,
  wheelIntoView,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {filterChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const chipsOf = (page: Page) =>
  page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');

const scrollers = (pane: Locator) =>
  pane.evaluate((root) => ({
    areas: root.querySelectorAll('[data-radix-scroll-area-viewport]').length,
    nested: [...root.querySelectorAll('*')].filter((element) => {
      const {overflowY} = getComputedStyle(element);
      return (
        /(auto|scroll)/.test(overflowY) &&
        element.scrollHeight > element.clientHeight + 1 &&
        !element.matches('[data-radix-scroll-area-viewport]')
      );
    }).length,
  }));

async function openHistory(page: Page, width = 1440) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto('/transactions');
}

function menuParts(page: Page) {
  const panel = filterPanel(page);
  const pane = panel.root
    .getByRole('group')
    .filter({hasNot: page.getByRole('searchbox', {name: 'Search filters'})})
    .filter({has: page.getByRole('heading', {level: 2})});
  return {...panel, pane};
}

async function openMenu(page: Page) {
  const panel = menuParts(page);
  await panel.trigger.click();
  await animationsSettled(panel.root);
  return panel;
}

const paying = (description: string, amount: string): TestBankTransactionInput =>
  shopRow(0, '2026-11-01', {description, amount});

async function merchantId(page: Page, name: string) {
  const response = await page.request.get(
    `${API_URL}/merchants?search=${encodeURIComponent(name)}`,
  );
  const {merchants} = (await response.json()) as MerchantGroupsResponse;
  return merchants.find((merchant) => merchant.name === name)!.id;
}

async function fourAccounts(bankData: BankData) {
  await bankData({
    accounts: [
      {name: 'Example Current', transactions: history()},
      {name: 'Example Savings'},
      {name: 'Example Joint'},
      {name: 'Example Closed', isActive: false},
    ],
  });
}

test('the filter menu lists the filters and the order, and opens Date beside it, unmoved and without scrolling', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const {list, pane} = await openMenu(page);
  const filters = list.getByRole('listitem').getByRole('button');
  await expect(filters).toHaveText([
    'Date',
    'Categories',
    'Merchant',
    'Bank accounts',
    'Amount',
    'Cash flow',
    'Tags',
    'Category source',
    'Newest first',
  ]);
  await expect(list.getByRole('heading')).toHaveText(['Filter by', 'Sort by']);
  await expect(pane).toHaveCount(0);
  const listBox = await boxOf(list);
  const viewport = pane.locator('[data-radix-scroll-area-viewport]');

  await filterPanel(page).open('Date');
  const dateBox = await boxOf(pane);
  expect(dateBox.x + dateBox.width).toBeLessThan(listBox.x);
  expect(dateBox.y).toBe(listBox.y);
  expect(await boxOf(list)).toEqual(listBox);
  await expect(filters.first()).toHaveAttribute('aria-expanded', 'true');
  expect(await viewport.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
    true,
  );
});

test('Categories opens in one scroll area under a search that stays put', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const {list, pane} = await openMenu(page);
  const filters = list.getByRole('listitem').getByRole('button');
  const viewport = pane.locator('[data-radix-scroll-area-viewport]');
  await filterPanel(page).open('Date');
  await filterPanel(page).open('Categories');
  await expect(filters.first()).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => scrollers(pane)).toEqual({areas: 1, nested: 0});
  const search = pane.getByPlaceholder('Search categories…');
  const searchBefore = await boxOf(search);
  await viewport.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(search)).y).toBeCloseTo(searchBefore.y, 0);
});

test('picked categories show on their chip and on the Categories row until Reset', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const {list, pane} = await openMenu(page);
  const filters = list.getByRole('listitem').getByRole('button');
  const listBox = await boxOf(list);
  await filterPanel(page).open('Categories');
  for (const name of ['Home improvement', 'Taxes and government'])
    await pane.getByRole('option', {name, exact: true}).click();
  await expect(filterChip(page, 'Home improvement, Taxes and government')).toBeVisible();
  await expect(filters.nth(1)).toHaveText('CategoriesHome improvement +1');
  const row = await boxOf(filters.nth(1));
  expect(row.x + row.width).toBeLessThanOrEqual(listBox.x + listBox.width);
  expect(
    await filters.nth(1).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await pane.getByRole('button', {name: 'Reset Categories', exact: true}).click();
  await expect(filters.nth(1)).toHaveText('Categories');
  await expect(page).not.toHaveURL(/categories=/);
});

test('Bank accounts lists the active accounts in a shorter panel than Categories, and hover marks one', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const {pane} = await openMenu(page);
  await filterPanel(page).open('Categories');
  await expect.poll(() => scrollers(pane)).toEqual({areas: 1, nested: 0});
  const fullHeight = (await boxOf(pane)).height;

  await filterPanel(page).open('Bank accounts');
  await expect.poll(() => scrollers(pane)).toEqual({areas: 1, nested: 0});
  const accounts = pane.getByRole('option');
  await expect(accounts).toHaveCount(3);
  await expect(pane.getByRole('combobox')).toHaveCount(0);
  await expect(accounts.first()).toHaveText('Example CurrentABN AMRO·EUR');
  expect((await boxOf(pane)).height).toBeLessThan(fullHeight);
  await accounts.nth(2).hover();
  await expect(accounts.nth(2)).toHaveAttribute('data-selected', 'true');
  await expect(accounts.first()).not.toHaveAttribute('data-selected', 'true');
});

test('Escape closes the menu from a second panel and keeps a picked category', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const {pane, root} = await openMenu(page);
  await filterPanel(page).open('Categories');
  await pane.getByRole('option', {name: 'Home improvement', exact: true}).click();
  await filterPanel(page).open('Bank accounts');
  await expect(pane.getByRole('option')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(root).toBeHidden();
  await expect(page).toHaveURL(/categories=%5B%22HOME_IMPROVEMENT%22/);
});

test('a panel opened from one found filter shows every option beside a menu that stays put', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page);
  const {list, pane} = await openMenu(page);
  await list.getByRole('searchbox', {name: 'Search filters'}).fill('sort');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  const menu = await boxOf(list);
  await list.getByRole('button', {name: /^Newest first/}).click();
  const orders = pane.getByRole('radio');
  await expect(orders).toHaveCount(4);
  const paneBox = await boxOf(pane);
  for (const order of await orders.all()) {
    const box = await boxOf(order);
    expect(box.y).toBeGreaterThanOrEqual(paneBox.y);
    expect(box.y + box.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);
  }
  expect(await boxOf(list)).toEqual(menu);
  await orders.last().click({trial: true});
});

test('the menu’s layout holds as its panels open: one search line, title inset, option spacing, round boxes, and a value of ordinary length shown whole', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page);
  const {list, pane} = await openMenu(page);
  const filterSearch = list.getByRole('searchbox', {name: 'Search filters'});
  await expect(filterSearch).toBeFocused();
  expect(await searchLine(filterSearch)).toEqual(SEARCH_LINE);

  await filterPanel(page).open('Categories');
  expect(await searchLine(pane.getByPlaceholder('Search categories…'))).toEqual(SEARCH_LINE);
  const textLeft = (heading: Locator) =>
    heading.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().left;
    });
  const title = pane.getByRole('heading', {level: 2});
  const [listBox, paneBox] = await Promise.all([boxOf(list), boxOf(pane)]);
  const titleInset = (await textLeft(title)) - paneBox.x;
  expect(titleInset).toBe((await textLeft(list.getByRole('heading').first())) - listBox.x);
  expect(Math.abs((await boxOf(title)).y - paneBox.y - titleInset)).toBeLessThanOrEqual(2);
  const options = pane.getByRole('option');
  const [first, second, third] = await Promise.all(
    [0, 1, 2].map((index) => boxOf(options.nth(index))),
  );
  expect(second.y - first.y).toBe(third.y - second.y);
  expect(await isRound(options.first().locator('[data-state]').first())).toBe(true);

  await filterPanel(page).open('Category source');
  await pane.getByRole('option', {name: 'From your history', exact: true}).click();
  const source = list.getByRole('button', {name: /^Category source/});
  await expect(source).toHaveText('Category sourceFrom your history');
  expect(
    await source
      .getByText('From your history')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);

  await filterPanel(page).open('Date');
  await pane.getByRole('radio', {name: 'Custom', exact: true}).click();
  await expect(pane.locator('select')).toHaveCount(0);
  await pane.getByRole('combobox', {name: 'Month', exact: true}).click();
  await page.getByRole('option', {name: 'August', exact: true}).click();
  await expect(pane.getByRole('grid').getByRole('row')).toHaveCount(7);
  await expect(pane.getByRole('columnheader').first()).toHaveText('Mo');
});

test('with more than eight bank accounts, their panel narrows them from a search box, by name or bank', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: Array.from({length: 9}, (_, index) => ({
      name: `Example account ${index + 1}`,
      transactions: index === 0 ? history() : [],
    })),
  });
  await bankData({
    statementFiles: true,
    accounts: [{name: 'Example Card', bankName: 'Example Bank'}],
  });
  await openHistory(page);
  const panel = await filterPanel(page).open('Bank accounts');
  await expect(panel.getByRole('option')).toHaveCount(10);
  const search = panel.getByPlaceholder('Search bank accounts…');
  await search.fill('account 7');
  await expect(panel.getByRole('option')).toHaveText(['Example account 7ABN AMRO·EUR']);
  await search.fill('Example Bank');
  await expect(panel.getByRole('option')).toHaveText(['Example CardExample Bank·EUR']);
});

test('a merchant chosen in the menu is named on its row and its chip before its own lookup answers, and one set by a link once it has', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          ...history(),
          paying('Example Bakery', '-500.00'),
          paying('Example Bookshop', '-400.00'),
        ],
      },
    ],
  });
  const bookshop = await merchantId(page, 'Example Bookshop');
  const lookup = /\/merchants\/[^/?]+$/;
  const releaseBakery = await holdRequests(page, lookup);
  let releaseBookshop: Awaited<ReturnType<typeof holdRequests>> | undefined;
  await openHistory(page);
  const chips = chipsOf(page);
  try {
    const panel = await filterPanel(page).open('Merchant');
    await panel.getByRole('option', {name: 'Example Bakery', exact: true}).click();
    await expect.poll(() => releaseBakery.held.length).toBe(1);
    await expect(chips).toHaveText(['Example Bakery']);
    await expect(panel.getByRole('button', {name: /^Merchant/})).toHaveText(
      'MerchantExample Bakery',
    );
    releaseBakery();
    await page.keyboard.press('Escape');

    releaseBookshop = await holdRequests(page, lookup);
    await page.goto(`/transactions?merchantGroup=${bookshop}`);
    await expect.poll(() => releaseBookshop?.held.length).toBe(1);
    await expect(chips).toHaveText(['One merchant']);
    releaseBookshop();
    await expect(chips).toHaveText(['Example Bookshop']);
  } finally {
    releaseBakery();
    releaseBookshop?.();
  }
});

test('a merchant set by a link is listed once and ticked in its panel, also when the list leaves it out, and unticking it removes the filter', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData({
    accounts: [
      {
        transactions: [
          paying('Example Bakery', '-500.00'),
          paying('Example Bookshop', '-400.00'),
          ...Array.from({length: 48}, (_, index) =>
            paying(
              `Example Store ${String.fromCharCode(65 + Math.floor(index / 26), 65 + (index % 26))} Market`,
              '-1.00',
            ),
          ),
          paying('Example Payer', '1200.00'),
        ],
      },
    ],
  });
  const [payer, bookshop] = [
    await merchantId(page, 'Example Payer'),
    await merchantId(page, 'Example Bookshop'),
  ];
  const release = await holdRequests(page, `**/merchants/${payer}`);
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.setFixedTime(TODAY);
  await page.goto(`/transactions?merchantGroup=${payer}`);
  const panel = await filterPanel(page).open('Merchant');
  const options = panel.getByRole('option');
  const ticked = panel.locator('[role="option"][data-checked]');
  try {
    await expect(panel.getByText('Loading merchants…')).toBeVisible();
  } finally {
    release();
  }
  await expect(options).toHaveCount(51);
  await expect(options.first()).toHaveText('Example Payer');
  await expect(options.nth(1)).toHaveText('Example Bakery');
  await expect(options.nth(2)).toHaveText('Example Bookshop');
  await expect(ticked).toHaveText(['Example Payer']);

  const search = panel.getByPlaceholder('Search merchants…');
  await search.fill('bak');
  await expect(options).toHaveText(['Example Bakery']);
  await search.fill('');
  await expect(ticked).toHaveText(['Example Payer']);
  await ticked.click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect(page.getByRole('list', {name: 'Filters in force'})).toHaveCount(0);
  await expect(ticked).toHaveCount(0);

  await page.goto(`/transactions?merchantGroup=${bookshop}`);
  await filterPanel(page).open('Merchant');
  await expect(options).toHaveCount(50);
  await expect(options.first()).toHaveText('Example Bakery');
  await expect(options.nth(1)).toHaveText('Example Bookshop');
  await expect(ticked).toHaveText(['Example Bookshop']);
});

test.describe('on a scaled display', () => {
  test.use({deviceScaleFactor: 1.25});

  for (const width of [1440, 768]) {
    test(`at ${width}px a filter's panel opens beside the menu without moving it, no taller than the menu, its options scrolling inside`, async ({
      page,
      bankData,
    }) => {
      await bankData({
        accounts: [{name: 'Example Current', transactions: history()}, {name: 'Example Savings'}],
      });
      await openHistory(page, width);
      const {list, pane} = await openMenu(page);
      const viewport = pane.locator('[data-radix-scroll-area-viewport]');
      const edges = (locator: Locator) =>
        locator.evaluate((element) => {
          const {left, right, top, bottom} = element.getBoundingClientRect();
          return {left, right, top, bottom};
        });
      const menu = await edges(list);

      for (const filter of ['Categories', 'Cash flow', 'Date']) {
        await filterPanel(page).open(filter);
        expect(await edges(list), `${filter}: the menu stays put`).toEqual(menu);
        const box = await edges(pane);
        expect(box.right, `${filter}: beside the menu`).toBeLessThan(menu.left);
        expect(box.left, `${filter}: on screen`).toBeGreaterThanOrEqual(0);
        expect(box.top).toBe(menu.top);
        expect(box.bottom, `${filter}: no taller than the menu`).toBeLessThanOrEqual(menu.bottom);
      }
      await filterPanel(page).open('Categories');
      expect(
        await viewport.evaluate((element) => element.scrollHeight > element.clientHeight),
      ).toBe(true);

      await filterPanel(page).open('Date');
      await pane.getByRole('radio', {name: 'Custom', exact: true}).click();
      const day = pane.getByRole('gridcell', {name: '5', exact: true}).first();
      await pane.getByRole('radiogroup').hover();
      await page.mouse.wheel(0, -2000);
      await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(0);
      await wheelIntoView(page, day);
      expect((await edges(pane)).bottom).toBeLessThanOrEqual(menu.bottom);
      expect(await edges(list)).toEqual(menu);
      const dayBox = await edges(day);
      expect(dayBox.top).toBeGreaterThanOrEqual(menu.top);
      expect(dayBox.bottom).toBeLessThanOrEqual(menu.bottom);
      await day.click();
      await expect(page).toHaveURL(/[?&]date=/);
    });
  }
});

test('shows every filter in force as a removable chip, Home drills included, and Clear removes them', async ({
  page,
  bankData,
}) => {
  const rent = [5, 6, 7, 8, 9, 10].map((month) => ({
    amount: '-650.00',
    bookingDate: `2026-${String(month).padStart(2, '0')}-03`,
    description: 'Example Housing',
  }));
  await bankData({accounts: [{transactions: [...history(), ...rent]}]});
  const recurring = (await (
    await page.request.get(`${API_URL}/recurring-series`, {params: {asOf: '2026-11-10'}})
  ).json()) as RecurringSeriesLists;
  const list = recordQueries(page, /\/bank-transactions$/);
  const params = new URLSearchParams({
    merchantGroup: `k_${'a'.repeat(32)}`,
    incomeSource: 'Example Employer',
    recurringSeriesKey: recurring.expenses.series[0].key,
    categoryStatuses: JSON.stringify(['FAILED']),
    categories: JSON.stringify(['GROCERIES', 'SHOPPING', 'HEALTH']),
    date: JSON.stringify({from: '2026-10-03', to: '2026-10-20'}),
    baseAmount: 'PRESENT',
    search: 'Example',
    uncategorized: 'true',
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?${params}`);

  const chips = chipsOf(page);
  await expect(chips).toHaveText([
    'Uncategorized',
    '3 Oct 2026 – 20 Oct 2026',
    'Groceries +2',
    'Included in EUR totals',
    'Categorization failed',
    'One recurring payment',
    'One merchant',
    'Example Employer',
  ]);
  await expect(
    page.getByRole('button', {name: 'Filter and sort, 3 on', exact: true}),
  ).toBeVisible();
  for (const chip of await chips.all())
    await expect(chip.locator('svg:not(.lucide-x)')).toHaveCount(1);
  await expect(
    chips.filter({has: page.getByRole('button', {name: /^Change filter: /})}),
  ).toHaveText(['3 Oct 2026 – 20 Oct 2026', 'Groceries +2', 'One merchant']);
  for (const chip of await chips
    .filter({hasText: /^(Uncategorized|Included|Categorization failed|One rec|Example Emp)/})
    .all())
    await expect(chip.getByRole('button')).toHaveAccessibleName(/^Remove filter: /);
  await page.getByRole('button', {name: 'Remove filter: One merchant'}).click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect.poll(() => list.last()?.has('filter[merchantGroup]')).toBe(false);
  expect(list.last()?.get('filter[incomeSource]')).toBe('Example Employer');
  await expect(chips).toHaveCount(7);

  await page.setViewportSize({width: 390, height: 844});
  await expect(chips).toHaveCount(7);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(chips).toHaveCount(0);
  await expect(page).toHaveURL(/search=Example/);
  await expect(page).not.toHaveURL(/[?&](date|categories|baseAmount|incomeSource|uncategorized)=/);
  await expect(page.getByRole('button', {name: 'Clear', exact: true})).toHaveCount(0);

  await page.goto(
    `/transactions?${new URLSearchParams({incomeSource: 'INCOME:example employer'})}`,
  );
  await expect(chips).toHaveText(['example employer']);
});
