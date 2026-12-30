import type {Locator, Page} from '@playwright/test';
import type {
  MerchantGroupsResponse,
  RecurringSeriesLists,
  TagWithCount,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY, history, paying} from '../../data/test-bank-data.data';
import {
  API_URL,
  expect,
  filterPanel,
  sortMenu,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {expectEscapeClears} from '../../utils/keyboard';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  bandAcross,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
  outOfReach,
  outside,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {recordQueries} from '../../utils/requests';
import {editChip, filterChip, openHistory, openLayer} from '../../utils/transaction-filters';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const scrollAreas = (layer: Locator) =>
  layer.evaluate(
    (root) =>
      [...root.querySelectorAll('*')].filter(
        (element) =>
          /(auto|scroll)/.test(getComputedStyle(element).overflowY) &&
          element.scrollHeight > element.clientHeight + 1,
      ).length,
  );

const edgesOf = async (locator: Locator) => {
  const {x, y, width, height} = await boxOf(locator);
  return {left: x, top: y, right: x + width, bottom: y + height};
};

const rowFill = (option: Locator) =>
  option.evaluate((element) => getComputedStyle(element, '::before').backgroundColor);
const CLEAR = 'rgba(0, 0, 0, 0)';

const FILTERS = [
  'Dates',
  'Merchant',
  'Category',
  'Amount',
  'Account',
  'Type',
  'Tags',
  'Category source',
];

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

test('the Filters pop-up lists the filters and opens Dates in their place with Back returning to its row', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await expect(layer.heading('Filters')).toBeFocused();
  await expect(layer.facets).toHaveText([
    'DatesAll time',
    'MerchantAny',
    'CategoryAny',
    'AmountAny',
    'AccountAll',
    'TypeAll',
    'TagsAny',
    'Category sourceAny',
  ]);

  await layer.facet('Dates').click();
  await expect(layer.heading('Dates')).toBeFocused();
  await expect(layer.facets).toHaveCount(0);
  await layer.back.click();
  await expect(layer.heading('Filters')).toBeVisible();
  await expect(layer.facets).toHaveCount(8);
  await expect(layer.facet('Dates')).toBeFocused();
});

test('Category opens in one scroll area under a search that stays put', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await layer.open('Dates');
  await layer.open('Category');
  await animationsSettled(layer.root);
  await expect.poll(() => scrollAreas(layer.root)).toBe(1);
  await expect(layer.root.getByRole('group', {name: 'Category', exact: true})).toBeVisible();
  const search = layer.root.getByRole('combobox', {name: 'Find category'});
  const searchBefore = await boxOf(search);
  const last = layer.root.getByRole('option').last();
  await expect(last).not.toBeInViewport();
  await layer.root.getByRole('option').first().hover();
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport();
  expect((await boxOf(search)).y).toBeCloseTo(searchBefore.y, 0);

  const field = search.locator('xpath=ancestor::label');
  const under = await boxOf(field);
  const options = layer.root.getByRole('option');
  const tops = await options.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().y));
  const passing = options.nth(tops.findIndex((top) => top > under.y + under.height - 24));
  await page.mouse.move(0, 0);
  await animationsSettled(passing);
  const alone = await bandAcross(field);
  const box = await boxOf(passing);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4);
  await expect.poll(() => rowFill(passing)).not.toBe(CLEAR);
  await animationsSettled(passing);
  expect((await bandAcross(field)).equals(alone)).toBe(true);
});

test('a category marked with the arrow keys shows nothing beside the search it passes under', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await layer.open('Category');
  await animationsSettled(layer.root);
  const search = layer.root.getByRole('combobox', {name: 'Find category'});
  const field = search.locator('xpath=ancestor::label');
  await search.focus();
  await animationsSettled(field);
  const alone = await bandAcross(field);
  const under = await boxOf(field);
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  const marked = layer.root.locator('[role=option][data-highlighted]');
  await marked.evaluate((option, line) => {
    let area = option.parentElement!;
    while (area.scrollHeight <= area.clientHeight) area = area.parentElement!;
    area.scrollTop += option.getBoundingClientRect().bottom - line - 14;
  }, under.y + under.height);
  await expect
    .poll(async () => {
      const {y, height} = await boxOf(marked);
      return y + height - under.y - under.height;
    })
    .toBeCloseTo(14, 0);
  await expect
    .poll(() => marked.evaluate((option) => getComputedStyle(option, '::before').outlineStyle))
    .toBe('solid');
  await animationsSettled(marked);
  expect((await bandAcross(field)).equals(alone)).toBe(true);
});

test('picked categories show on the Category row until Reset, and reach the list only once shown', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await layer.open('Category');
  for (const name of ['Home improvement', 'Taxes and government']) await layer.option(name).click();
  await layer.back.click();
  await expect(layer.facet('Category')).toHaveText('CategoryHome improvement +1');
  expect(await outside(layer.facet('Category'), '*')).toEqual([]);
  await expect(page).not.toHaveURL(/categories=/);

  await layer.open('Category');
  await expect(layer.reset).toBeEnabled();
  await layer.reset.press('Enter');
  await expect(layer.reset).toHaveAttribute('aria-disabled', 'true');
  await expect(layer.reset).toBeFocused();
  await layer.back.click();
  await expect(layer.facet('Category')).toHaveText('CategoryAny');
  await expect(layer.reset).toHaveAttribute('aria-disabled', 'true');

  await layer.open('Dates');
  await layer.choice('This month').click();
  await layer.reset.press('Enter');
  await expect(layer.root.locator('[aria-pressed="true"]')).toHaveText(['All time']);
  await expect(layer.reset).toBeFocused();
  await layer.open('Amount');
  await layer.root.getByLabel('At most').fill('20');
  await layer.back.click();
  await expect(layer.reset).toBeEnabled();
  await layer.reset.press('Enter');
  await expect(layer.facet('Amount')).toHaveText('AmountAny');
  await expect(layer.reset).toBeFocused();

  await layer.open('Category');
  for (const name of ['Home improvement', 'Taxes and government']) await layer.option(name).click();
  await layer.close();
  await expect(filterChip(page, 'Home improvement, Taxes and government')).toBeVisible();
  await expect(page).toHaveURL(/categories=/);
});

test('Account lists the active accounts in a shorter pop-up than Category, and hover marks one', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await layer.open('Category');
  await animationsSettled(layer.root);
  const fullHeight = (await boxOf(layer.root)).height;

  await layer.open('Account');
  const accounts = layer.root.locator('[aria-pressed]');
  await expect(accounts).toHaveCount(3);
  await expect(layer.root.getByRole('combobox')).toHaveCount(0);
  await expect(accounts.first()).toHaveAccessibleName('Example Current');
  await expect.poll(async () => (await boxOf(layer.root)).height).toBeLessThan(fullHeight);
  expect(await scrollAreas(layer.root)).toBe(0);
  await accounts.nth(2).hover();
  await expect.poll(() => rowFill(accounts.nth(2))).not.toBe(CLEAR);
  expect(await rowFill(accounts.first())).toBe(CLEAR);
});

for (const [width, height] of [
  [1040, 620],
  [1040, 760],
  [1211, 700],
  [1440, 900],
])
  test(`at ${width} by ${height} each filter opens and closes with the pop-up on one side of its button, its near edge in place and its title in view`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await fourAccounts(bankData);
    await openHistory(page, {width, height});
    const button = await edgesOf(filterPanel(page).trigger);
    const layer = await openLayer(page);
    await animationsSettled(layer.root);
    const near = (await edgesOf(layer.root)).top;
    expect(near).toBeGreaterThan(button.bottom);
    await expect(layer.facets).toHaveCount(FILTERS.length);
    for (const title of FILTERS) {
      await layer.root.getByRole('button', {name: new RegExp(`^${title}\\b(?! source)`)}).click();
      await expect(layer.heading(title)).toBeInViewport({ratio: 1});
      await animationsSettled(layer.root);
      const step = await edgesOf(layer.root);
      expect(step.top, title).toBeCloseTo(near, 0);
      expect(step.bottom, title).toBeLessThanOrEqual(height);
      await layer.back.click();
      await animationsSettled(layer.root);
      expect((await edgesOf(layer.root)).top, `back from ${title}`).toBeCloseTo(near, 0);
    }
  });

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px every filter keeps its row one line high with a very long value`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const long = 'EXAMPLESHOPWITHAVERYLONGNAMEANDNOSPACES';
    const {bankAccounts} = await bankData({
      accounts: [
        {
          name: `Example ${long}`,
          transactions: [
            {...paying(long, '-500.00'), tags: [{name: long, color: 'blue'}]},
            ...history(),
          ],
        },
        {name: 'Example Savings'},
      ],
    });
    await page.goto('/transactions');
    const tags = (await (await page.request.get(`${API_URL}/tags`)).json()) as TagWithCount[];
    const chosen = new URLSearchParams({
      merchantGroup: await merchantId(page, long),
      date: JSON.stringify({from: '2025-01-01', to: '2026-11-10'}),
      amount: JSON.stringify({min: '1234567.89', max: '9234567.89'}),
      categories: JSON.stringify(['HOME_IMPROVEMENT', 'TAXES_AND_GOVERNMENT']),
      bankAccountIds: JSON.stringify([bankAccounts[0].id]),
      cashFlows: JSON.stringify(['OWN_TRANSFER', 'SPENDING']),
      tagIds: JSON.stringify([tags[0].id]),
      categorySources: JSON.stringify(['HISTORY', 'MANUAL']),
      sort: JSON.stringify({by: 'amount', order: 'ASC'}),
    });
    for (const at of [atUsualText, atLargeText]) {
      const rows = async (search: string) => {
        await openHistory(page, {width, height: 900}, search);
        return openLayer(page);
      };
      let empty: number[] = [];
      const heights = (facets: Locator) =>
        facets.evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
      const {facets} = await rows('');
      await expect(facets).toHaveCount(8);
      await at(page, async () => {
        empty = await heights(facets);
      });
      const {facet} = await rows(`?${chosen}`);
      await expect(facets).toHaveCount(8);
      await expect(facet('Merchant')).toHaveText(`Merchant${long}`);
      await expect(facet('Tags')).toHaveText(`Tags${long}`);
      await expect(facet('Category source')).not.toHaveText('Category sourceAny');
      await at(page, async () => {
        expect(layoutShifts(empty, await heights(facets))).toEqual([]);
        for (const row of await allOf(facets)) expect(await outside(row, '*')).toEqual([]);
      });
    }
  });

for (const [width, height, at] of [
  [1211, 320, atUsualText],
  [1280, 300, atUsualText],
  [1280, 320, atUsualText],
  [1280, 340, atUsualText],
  [1280, 320, atLargeText],
  [1280, 400, atLargeText],
  [1280, 440, atLargeText],
  [1040, 290, atUsualText],
  [360, 225, atUsualText],
] as const)
  test(`in a window of ${width} by ${height}${at === atLargeText ? ' at 150% text' : ''} everything in Filters, Dates, Merchant and Category can be reached and pressed`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await fourAccounts(bankData);
    await openHistory(page, {width, height});
    await at(page, async () => {
      const layer = await openLayer(page);
      const controls = layer.root.locator('button:enabled, input:not([type="hidden"])');
      await animationsSettled(layer.root);
      expect(await outOfReach(controls), 'Filters').toEqual([]);
      for (const [title, choice] of [
        ['Dates', 'Last year'],
        ['Merchant', 'Example Shop 1'],
        ['Category', 'Groceries'],
      ]) {
        await layer.facet(title).click();
        await expect(layer.heading(title)).toBeVisible();
        await expect(layer.root.getByText(choice, {exact: true})).toBeAttached();
        await animationsSettled(layer.root);
        expect(await outOfReach(controls), title).toEqual([]);
        await layer.back.click();
      }
      await layer.facet('Category').click();
      await layer.option('Groceries').click();
      await layer.close();
      await expect(page).toHaveURL(/GROCERIES/);
    });
  });

test('with a touch keyboard over the lower part of a tablet, the merchants searched for can be seen and picked, and the pop-up stays where it opened', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page, {width: 1180, height: 760});
  const layer = await openLayer(page);
  await layer.open('Merchant');
  await expect(layer.option('Example Shop 1')).toBeVisible();
  await animationsSettled(layer.root);
  const {top} = await edgesOf(layer.root);
  const search = layer.root.getByRole('combobox');
  await search.click();
  const VISIBLE = 345;
  await page.evaluate((height) => {
    Object.defineProperty(VisualViewport.prototype, 'height', {get: () => height});
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, VISIBLE);
  await search.pressSequentially('Shop 1');
  const merchant = layer.option('Example Shop 1');
  const merchantBottom = async () => (await edgesOf(merchant)).bottom;
  await expect.poll(merchantBottom).toBeLessThanOrEqual(VISIBLE);
  await expect(layer.option('Example Shop 2')).toHaveCount(0);
  await search.press('Space');
  await expect(search).toHaveValue('Shop 1 ');
  await expect
    .poll(merchantBottom, 'after a letter that finds the same')
    .toBeLessThanOrEqual(VISIBLE);
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ratio: 1});
  await expect(merchant).toBeInViewport({ratio: 1});
  expect((await edgesOf(layer.root)).top).toBeCloseTo(top, 0);
  const at = await boxOf(merchant);
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(layer.facet('Merchant')).toHaveText('MerchantExample Shop 1');
});

test('Escape clears the search in an open filter, goes back to the row that opened it, then closes the pop-up and leaves the list as it was', async ({
  page,
  bankData,
}) => {
  await fourAccounts(bankData);
  await openHistory(page);
  const layer = await openLayer(page);
  await layer.open('Category');
  const search = layer.root.getByRole('combobox', {name: 'Find category'});
  await search.fill('home');
  await expectEscapeClears(search);
  await expect(layer.heading('Category')).toBeVisible();
  await layer.option('Home improvement').click();
  await page.keyboard.press('Escape');
  await expect(layer.heading('Filters')).toBeVisible();
  await expect(layer.facet('Category')).toHaveText('CategoryHome improvement');
  await expect(layer.facet('Category')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(layer.heading('Category')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(layer.facet('Category')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(layer.root).toBeHidden();
  await expect(layer.trigger).toBeFocused();
  await expect(page).not.toHaveURL(/categories=/);
  await openLayer(page);
  await expect(layer.facet('Category')).toHaveText('CategoryAny');
});

for (const width of [1440, 1000, 390, 320])
  test(`at ${width}px Sort by is in the three-dots menu and on its chip, and Reset in Filters leaves the order alone`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width, height: 844});
    const {filters, chips} = transactionList(page);
    const sort = sortMenu(page);
    await sort.more.focus();
    await page.keyboard.press('Enter');
    await expect(sort.item).toHaveAccessibleName('Sort by Newest first');
    await animationsSettled(transactionsMenu(page).menu);
    await sort.item.press('Enter');
    await expect(sort.heading).toBeVisible();
    await expect(transactionsMenu(page).menu).toHaveCount(0);
    await animationsSettled(sort.root);
    await expect(sort.heading).toBeFocused();
    await expect(sort.orders).toHaveText([
      'Newest first',
      'Oldest first',
      'Largest out first',
      'Largest in first',
    ]);
    const pane = await edgesOf(sort.root);
    for (const order of await allOf(sort.orders)) {
      const box = await edgesOf(order);
      expect(box.top).toBeGreaterThanOrEqual(pane.top);
      expect(box.bottom).toBeLessThanOrEqual(pane.bottom);
    }
    await sort.orders.last().press('Enter');
    await expect(sort.root).toBeHidden();
    await expect(sort.more).toBeFocused();
    await expect(chips).toHaveText(['Largest in first']);

    const layer = await openLayer(page);
    await layer.open('Category');
    await layer.option('Groceries').click();
    await layer.reset.click();
    await layer.close();
    await expect(chips).toHaveText(['Largest in first']);

    await editChip(page, 'Largest in first', 'sort by').click();
    await expect(sort.picked).toHaveText('Largest in first');
    await sort.order('Newest first').click();
    await expect(sort.root).toBeHidden();
    await expect(chips).toHaveCount(0);
    await expect(filters).toBeFocused();
  });

test('the pop-up’s layout holds as its filters open: a centred title, even option spacing, a value of ordinary length shown whole, and dates typed in two fields', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page);
  const layer = await openLayer(page);
  const centre = async (locator: Locator) => {
    const {left, right} = await edgesOf(locator);
    return (left + right) / 2;
  };
  expect(await centre(layer.heading('Filters'))).toBeCloseTo(await centre(layer.root), 0);

  await layer.open('Category');
  await animationsSettled(layer.root);
  expect(await centre(layer.heading('Category'))).toBeCloseTo(await centre(layer.root), 0);
  const options = layer.root.getByRole('option');
  const [first, second, third] = await Promise.all(
    [0, 1, 2].map((index) => boxOf(options.nth(index))),
  );
  expect(second.y - first.y).toBeCloseTo(third.y - second.y, 1);

  await layer.open('Category source');
  await layer.choice('Based on your choices').click();
  await layer.back.click();
  const source = layer.facet('Category source');
  await expect(source).toHaveText('Category sourceBased on your choices');
  expect(
    await source
      .getByText('Based on your choices')
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);

  await layer.open('Dates');
  const [from, to] = await Promise.all([
    boxOf(layer.root.getByLabel('From')),
    boxOf(layer.root.getByLabel('To')),
  ]);
  expect(from.y).toBe(to.y);
  expect(from.width).toBeCloseTo(to.width, 0);
  expect(to.x).toBeGreaterThan(from.x + from.width);
});

test('with more than eight bank accounts, Account narrows them from a search box, by name or bank', async ({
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
  const panel = await filterPanel(page).open('Account');
  await expect(panel.getByRole('option')).toHaveCount(10);
  const search = panel.getByRole('combobox', {name: 'Find account'});
  await search.fill('account 7');
  await expect(panel.getByRole('option')).toHaveText([/Example account 7$/]);
  await search.fill('Example Bank');
  await expect(panel.getByRole('option')).toHaveAccessibleName('Example Card');
  await panel.getByRole('option').click();
  await filterPanel(page).close();
  await expect(page).toHaveURL(/bankAccountIds=/);
  await expect(filterChip(page, 'Example Card')).toBeVisible();
});

test('a merchant picked in Filters is named on its row and its chip before its own lookup answers, and one set by a link once it has', async ({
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
  const {chips} = transactionList(page);
  try {
    const panel = await filterPanel(page).open('Merchant');
    await panel.getByRole('option', {name: 'Example Bakery', exact: true}).click();
    await expect(filterPanel(page).facet('Merchant')).toHaveText('MerchantExample Bakery');
    await expect.poll(() => releaseBakery.held.length).toBe(1);
    await filterPanel(page).close();
    await expect(chips).toHaveText(['Example Bakery']);
    releaseBakery();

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

test('a merchant set by a link is listed once and ticked in Filters, also when the list leaves it out, and Reset removes the filter', async ({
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
  const ticked = panel.getByRole('option', {selected: true});
  try {
    await expect(panel.getByText('Loading merchants…')).toBeVisible();
  } finally {
    release();
  }
  await expect(options).toHaveCount(51);
  await expect(options.first()).toHaveText('Example Payer');
  const [incomeMark, spendingMark] = [0, 1].map((nth) =>
    options.nth(nth).getByTestId('merchant-logo-tile'),
  );
  await expect(incomeMark).toHaveAttribute('data-letter', 'E');
  await expect(incomeMark).toHaveCSS(
    'background-color',
    await themeColour(page, 'category-groceries'),
  );
  await expect(spendingMark).toHaveAttribute('data-letter', 'E');
  await expect(options.nth(1)).toHaveText('Example Bakery');
  await expect(options.nth(2)).toHaveText('Example Bookshop');
  await expect(ticked).toHaveText(['Example Payer']);

  const search = panel.getByRole('combobox', {name: 'Find merchant'});
  await search.fill('bak');
  await expect(options).toHaveText(['Example Bakery']);
  await search.fill('');
  await expect(ticked).toHaveText(['Example Payer']);
  await filterPanel(page).reset.click();
  await expect(ticked).toHaveCount(0);
  await filterPanel(page).close();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect(transactionList(page).chips).toHaveCount(0);

  await page.goto(`/transactions?merchantGroup=${bookshop}`);
  await filterPanel(page).open('Merchant');
  await expect(options).toHaveCount(50);
  await expect(options.first()).toHaveText('Example Bakery');
  await expect(options.nth(1)).toHaveText('Example Bookshop');
  await expect(ticked).toHaveText(['Example Bookshop']);
});

test.describe('on a scaled display', () => {
  test.use({deviceScaleFactor: 1.25});

  for (const width of [1440, 1000]) {
    test(`at ${width}px the Filters pop-up stays on screen with each filter open, its options scrolling inside and Show in reach`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await bankData({
        accounts: [{name: 'Example Current', transactions: history()}, {name: 'Example Savings'}],
      });
      await openHistory(page, {width, height: 700});
      const layer = await openLayer(page);
      for (const filter of ['Category', 'Type', 'Dates']) {
        await layer.open(filter);
        await animationsSettled(layer.root);
        const box = await edgesOf(layer.root);
        expect(box.left, `${filter}: on screen`).toBeGreaterThanOrEqual(0);
        expect(box.right, `${filter}: on screen`).toBeLessThanOrEqual(width);
        expect(box.top, `${filter}: on screen`).toBeGreaterThanOrEqual(0);
        expect(box.bottom, `${filter}: on screen`).toBeLessThanOrEqual(700);
        await expect(layer.show).toBeInViewport({ratio: 0.99});
      }
      await layer.open('Category');
      await animationsSettled(layer.root);
      const option = layer.option('Transfer out');
      await layer.root.getByRole('option').first().hover();
      await page.mouse.wheel(0, 2000);
      await expect(option).toBeInViewport();
      await option.click();
      await layer.close();
      await expect(page).toHaveURL(/TRANSFER_OUT/);
    });
  }
});

test('shows every filter in force as a removable chip, Home drills included, and Clear all removes them', async ({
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
    baseAmount: 'MISSING',
    search: 'Example',
    uncategorized: 'true',
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/transactions?${params}`);

  const {chips, clearAll, filters} = transactionList(page);
  await expect(chips).toHaveText([
    '3 Oct 2026 – 20 Oct 2026',
    'One merchant',
    'Groceries +2',
    'Uncategorized',
    "Couldn't be categorized",
    'Not in EUR totals',
    'One recurring payment',
    'Example Employer',
  ]);
  await expect(page.getByRole('button', {name: 'Filters · 8', exact: true})).toBeVisible();
  await expect(chips.getByRole('button', {name: /, edit /})).toHaveText([
    '3 Oct 2026 – 20 Oct 2026',
    'One merchant',
    'Groceries +2',
  ]);
  await expect(chips.getByRole('button', {name: /^Remove /})).toHaveCount(8);
  await expect(filterChip(page, 'Groceries, Shopping, Health and fitness')).toBeVisible();
  await filterChip(page, 'One merchant').click();
  await expect(page).not.toHaveURL(/merchantGroup/);
  await expect.poll(() => list.last()?.has('filter[merchantGroup]')).toBe(false);
  expect(list.last()?.get('filter[incomeSource]')).toBe('Example Employer');
  await expect(chips).toHaveCount(7);
  await expect(chips.getByRole('button', {name: 'Groceries +2, edit category'})).toBeFocused();

  await page.setViewportSize({width: 390, height: 844});
  await expect(chips).toHaveCount(7);
  await expectNoHorizontalOverflow(page);
  await clearAll.click();
  await expect(chips).toHaveCount(0);
  await expect(filters).toBeFocused();
  await expect(page).toHaveURL(/search=Example/);
  await expect(page).not.toHaveURL(/[?&](date|categories|baseAmount|incomeSource|uncategorized)=/);
  await expect(clearAll).toHaveCount(0);

  await page.goto(
    `/transactions?${new URLSearchParams({incomeSource: 'INCOME:example employer'})}`,
  );
  await expect(chips).toHaveText(['example employer']);
});
