import type {Locator, Page, Request} from '@playwright/test';
import type {
  BankTransactionBulkCategoryUpdate,
  BankTransactionCategory,
  TestBankDataRequest,
} from '@wisp/contracts';

import {TODAY, history, shopRow} from '../../data/test-bank-data.data';
import {
  categorizeWalk,
  expect,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectOnPaper,
  expectPressableAcross44px,
  expectTheme,
  fingerOn,
  layoutShifts,
  pageScroller,
  storeTheme,
  swipeDrawerDown,
} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {refocus} from '../../utils/saved-data';
import {pressUntil} from '../../utils/transaction-category';
import {REFUSED} from '../../utils/transaction-correction';
import {filterChip, transactionsUncategorized} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1440, height: 900};
const LINK = '/transactions?uncategorized=true&oneByOne=true';

const open = (
  index: number,
  day: string,
  description: string,
  more: Parameters<typeof shopRow>[2] = {},
) => shopRow(index, day, {description, category: 'NEEDS_REVIEW', ...more});

const MARKET = 'Example Market';
const market = (): TestBankDataRequest => ({
  accounts: [
    {
      name: 'A. Example',
      details: 'Joint savings',
      transactions: [
        ...['2026-11-10', '2026-11-07', '2026-11-03'].map((day, index) =>
          open(index, day, MARKET, {
            amount: `-1${index}.40`,
            categorySuggestions: ['EATING_OUT', 'SHOPPING'],
          }),
        ),
        open(3, '2026-11-09', 'City Transit', {amount: '-3.40'}),
        open(4, '2026-11-08', 'City Transit', {amount: '-3.40'}),
        open(5, '2026-11-09', 'Example Employer', {amount: '2500.00'}),
        shopRow(6, '2026-10-02', {description: MARKET, amount: '-20.00'}),
        shopRow(7, '2026-10-01', {description: MARKET, category: 'SHOPPING'}),
      ],
    },
  ],
});

function recordFilings(page: Page) {
  const filings: {ids: string[]; category: string}[] = [];
  page.on('response', (response) => {
    if (!response.url().endsWith('/bank-transactions/bulk-category') || !response.ok()) return;
    const {transactionIds = [], category} = response
      .request()
      .postDataJSON() as BankTransactionBulkCategoryUpdate;
    filings.push({ids: [...transactionIds].sort(), category});
  });
  return filings;
}

async function openFromList(page: Page, viewport = PHONE) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(viewport);
  await page.goto('/transactions?uncategorized=true');
  await transactionList(page).categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.merchant(MARKET)).toBeVisible();
  await animationsSettled(walk.root);
  return walk;
}

test('on a phone, a row opens in a drawer that a reload keeps, in both themes, and Escape takes it out of the address', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(PHONE);
  await storeTheme(page, 'light');
  await page.goto('/transactions');
  await expectTheme(page, 'light');
  await expect(list.rows).toHaveCount(50);
  await expect(page.getByRole('complementary')).toHaveCount(0);

  await transactionRow(page, 'Example Shop 3').open.click();
  const details = transactionDetails(page);
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await animationsSettled(details.root);
  await expectOnPaper(details.root);
  await storeTheme(page, 'dark');
  await page.reload();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await expectTheme(page, 'dark');
  await animationsSettled(details.root);
  await expectOnPaper(details.root);
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(page).not.toHaveURL(/transactionId/);
});

for (const [screen, viewport] of Object.entries({phone: PHONE, desktop: DESKTOP}))
  test(`on a ${screen}, Categorize files a merchant's ticked payments at once and goes on to the next, each step alike`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData(market());
    const ids = bankAccounts[0].transactionIds;
    const filings = recordFilings(page);
    const filing = (category: string, ...rows: number[]) => ({
      ids: rows.map((row) => ids[row]).sort(),
      category,
    });
    const walk = await openFromList(page, viewport);
    const header = (await boxOf(walk.header)).height;

    expect(
      await walk.root.evaluate((element) => element.contains(document.activeElement)),
      'focus starts in the dialog',
    ).toBe(true);
    await expect(walk.search).toHaveCount(0);
    await expect(walk.left).toHaveText('6 payments left');
    await expect(walk.root.getByRole('status')).toHaveText(
      `6 payments left. ${MARKET}, 3 of 3 payments ticked.`,
    );
    await expect(walk.amount).toHaveText('-€34.20');
    await expect(walk.previous).toBeDisabled();
    await expect(walk.suggested.getByRole('button')).toHaveText([/^Eating out/, /^Shopping/]);

    await walk.payments.click();
    await walk.payment(/3 Nov · Joint savings/).click();
    await walk.alreadyIn('Groceries').getByRole('checkbox').click();
    await expect(walk.alreadyIn('Shopping').getByRole('checkbox')).not.toBeChecked();
    await expect(walk.payments).toHaveText('3 payments');
    await expect(walk.amount).toHaveText('-€41.80');
    await walk.payments.click();
    await walk.onTop(/^Shopping/).click();

    await expect(walk.merchant('City Transit')).toBeVisible();
    await expect(walk.merchant('City Transit')).toBeFocused();
    expect(filings).toEqual([filing('SHOPPING', 0, 1, 6)]);
    await expect(walk.left).toHaveText('3 payments left');
    await expect(walk.suggested).toHaveCount(0);
    await walk.search.fill('trave');
    await walk.category('Travel').click();

    await expect(walk.merchant('Example Employer')).toBeVisible();
    expect(filings).toHaveLength(2);
    await expect(walk.header).toContainText('9 Nov · Joint savings');
    await expect(walk.categories.getByRole('option').first()).toHaveText('Income');
    expect((await boxOf(walk.header)).height).toBe(header);
  });

for (const [screen, viewport] of Object.entries({phone: PHONE, desktop: DESKTOP}))
  test(`on a ${screen}, Previous shows the chosen category and another one files the same payments anew, and the end lists what went where`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData(market());
    const ids = bankAccounts[0].transactionIds;
    const filings = recordFilings(page);
    const walk = await openFromList(page, viewport);
    const dialog = await boxOf(walk.root);
    const isWide = viewport === DESKTOP;
    await expect(walk.allCategories.locator('svg.lucide-chevron-down')).toBeVisible({
      visible: !isWide,
    });
    await expect(walk.allCategories.getByText('/')).toBeVisible({visible: isWide});
    await walk.payments.click();
    await walk.payment(/3 Nov · Joint savings/).click();
    await walk.onTop(/^Shopping/).click();
    await walk.category('Travel').click();
    await expect(walk.merchant('Example Employer')).toBeVisible();
    await pressUntil(walk.previous, walk.merchant('City Transit'));
    await expect(walk.onTop(/^Travel/)).toHaveAttribute('aria-pressed', 'true');
    await expect(walk.next).toBeVisible();
    expect(filings).toHaveLength(2);
    await walk.allCategories.click();
    await expect(walk.search).not.toBeFocused();
    await walk.category('Transportation').click();
    await expect(walk.merchant('Example Employer')).toBeVisible();
    expect(filings[2]).toEqual({ids: [ids[3], ids[4]].sort(), category: 'TRANSPORTATION'});

    const end = walk.root.getByRole('heading', {name: '2 payments skipped'});
    await pressUntil(walk.skip, end);
    await expect(end).toBeFocused();
    await expect(walk.whereItWent.getByRole('listitem')).toHaveText([
      /Example Employer\s*Uncategorized/,
      new RegExp(`${MARKET}\\s*Shopping · 2 payments, Uncategorized · 1 payment`),
      /City Transit\s*Transportation · 2 payments/,
    ]);
    await animationsSettled(walk.root);
    expect(await boxOf(walk.root), 'the dialog keeps its size').toEqual(dialog);
    await walk.whereItWent.getByRole('button', {name: /City Transit/}).click();
    await expect(walk.onTop(/^Transportation/)).toHaveAttribute('aria-pressed', 'true');
    await pressUntil(walk.next, end);
    await walk.finish.click();
    await expect(walk.root).toHaveCount(0);
    await expect(transactionList(page).rows).toHaveCount(2);
    await expect(transactionsUncategorized(page, 2)).toBeVisible();
    await expect(page).not.toHaveURL(/oneByOne/);
    await page.goBack();
    await expect(walk.root).toHaveCount(0);
  });

test('with no payment ticked, no category can be pressed and the reason stands in words', async ({
  page,
  bankData,
}) => {
  await bankData(market());
  const filings = recordFilings(page);
  const walk = await openFromList(page);
  await walk.payments.click();
  const ticks = walk.root.getByRole('group', {name: 'Payments', exact: true}).getByRole('checkbox');
  await expect(ticks).toHaveCount(3);
  const places = async () =>
    (await Promise.all([walk.header, walk.merchant(MARKET), walk.payments].map(boxOf))).map(
      ({y, height}) => ({y, height}),
    );
  const before = await places();
  for (const tick of await ticks.all()) await tick.click();
  expect(layoutShifts(before, await places()), 'the reason has its room').toEqual([]);
  await expect(walk.header).toContainText('Tick a payment first');
  await expect(walk.amount).toHaveCount(0);
  await atLargeText(page, async () => {
    const [button, reason] = await Promise.all(
      [walk.payments, walk.header.getByText('Tick a payment')].map(boxOf),
    );
    expect(reason.y).toBeGreaterThanOrEqual(button.y + button.height - 1);
  });
  await expect(walk.onTop(/^Shopping/)).toHaveAttribute('aria-disabled', 'true');
  await walk.onTop(/^Shopping/).dispatchEvent('click');
  await ticks.first().click();
  await expect(walk.onTop(/^Shopping/)).not.toHaveAttribute('aria-disabled');
  await expect(walk.merchant(MARKET)).toBeVisible();
  expect(filings).toEqual([]);
});

test('on a desktop, the keys pick, search and step, and are letters while typing', async ({
  page,
  bankData,
}) => {
  await bankData(market());
  const filings = recordFilings(page);
  const walk = await openFromList(page, DESKTOP);
  await expect(walk.root.locator('[data-key-hint]:visible')).toHaveText(['1', '2', '/', '←', '→']);
  await page.keyboard.press('/');
  await expect(walk.search).toBeFocused();
  await expect(walk.search).toHaveValue('');
  await page.keyboard.type('2');
  await expect(walk.search).toHaveValue('2');
  await page.keyboard.press('ArrowRight');
  await expect(walk.merchant(MARKET)).toBeVisible();
  expect(filings).toEqual([]);
  await walk.merchant(MARKET).click();
  await page.keyboard.press('2');
  await expect(walk.merchant('City Transit')).toBeVisible();
  await expect.poll(() => filings.map(({category}) => category)).toEqual(['SHOPPING']);
  await expect(async () => {
    await page.keyboard.press('ArrowLeft');
    await expect(walk.merchant(MARKET)).toBeVisible({timeout: 300});
  }).toPass();
});

test('on a phone, the opened list and a long scroll keep the name and the amount in a slim bar', async ({
  page,
  bankData,
}) => {
  await bankData(market());
  const walk = await openFromList(page);
  await expect(walk.root.locator('[data-key-hint]:visible')).toHaveCount(0);
  const top = await boxOf(walk.allCategories);
  await walk.allCategories.click();
  await expect(walk.search).toBeVisible();
  await animationsSettled(walk.root);
  expect((await boxOf(walk.root.locator('label'))).y).toBeCloseTo(top.y, 0);
  await expect(walk.category('Uncategorized')).toHaveCount(0);
  await expect(walk.slimBar).toHaveCSS('opacity', '0');
  await walk.categories.hover();
  await page.mouse.wheel(0, 900);
  await expect(walk.slimBar).toHaveCSS('opacity', '1');
  await expect(walk.slimBar).toHaveText(`${MARKET}-€34.20`);
  const bar = await boxOf(walk.slimBar);
  expect((await boxOf(walk.root.locator('label'))).y).toBeGreaterThanOrEqual(bar.y + bar.height);
  await walk.search.fill('zzz');
  await expect(walk.root.getByText('No categories found.')).toBeVisible();
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 320, height: 568}, hasTouch: true, isMobile: true});

  test('every control of a step takes a press across 44 px, and a tap on the search with nothing found is safe', async ({
    page,
    bankData,
  }) => {
    await bankData(market());
    const walk = await openFromList(page, {width: 320, height: 568});
    await expectPressableAcross44px(walk.root);
    await walk.payments.tap();
    await animationsSettled(walk.root);
    await expectPressableAcross44px(walk.root);
    await walk.payments.tap();
    await walk.allCategories.tap();
    await animationsSettled(walk.root);
    await expectPressableAcross44px(walk.root);
    await expect(walk.search).not.toBeFocused();
    const thrown: Error[] = [];
    page.on('pageerror', (error) => thrown.push(error));
    await walk.search.fill('zzz');
    await expect(walk.root.getByText('No categories found.')).toBeVisible();
    await walk.search.blur();
    await walk.search.tap();
    await expect(walk.search).toBeFocused();
    expect(thrown).toEqual([]);
    await walk.search.fill('');
    await swipeDrawerDown(page, walk.root);
    await expect(walk.root).toHaveCount(0);
    await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  });

  test('a swipe down closes to the list as a finger scrolled it', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A finger is sent through Chromium CDP.');
    await bankData(market());
    const walk = await openFromList(page, {width: 320, height: 568});
    await swipeDrawerDown(page, walk.root);
    const scrolled = () => pageScroller(page).evaluate(({scrollTop}) => scrollTop);
    const finger = await fingerOn(page);
    await finger.down({x: 160, y: 400});
    await finger.moveTo({y: 340}, 12);
    await finger.lift();
    await expect.poll(scrolled).toBeGreaterThan(0);
    await transactionList(page).categorize.tap();
    await expect(walk.merchant('Example Market')).toBeVisible();
    const before = await scrolled();
    expect(before).toBeGreaterThan(0);
    await swipeDrawerDown(page, walk.root);
    expect(await scrolled()).toBe(before);
  });
});

for (const {viewport, at, text} of [
  {viewport: {width: 320, height: 568}, at: atLargeText, text: '150%'},
  {viewport: {width: 844, height: 390}, at: atUsualText, text: 'usual'},
])
  test(`in a window ${viewport.width} by ${viewport.height} px at ${text} text, a step opens with a category in sight, and the slim bar shows the whole reason`, async ({
    page,
    bankData,
  }) => {
    await bankData(market());
    const walk = await openFromList(page, viewport);
    await at(page, async () => {
      await expect(walk.onTop(/^Eating out/)).toBeInViewport({ratio: 0.9});
      await walk.payments.click();
      const ticks = walk.root
        .getByRole('group', {name: 'Payments', exact: true})
        .getByRole('checkbox');
      for (const tick of await ticks.all()) await tick.click();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      const reason = walk.slimBar.getByText('Tick a payment first');
      expect(
        await reason.evaluate(({scrollWidth, clientWidth}) => scrollWidth <= clientWidth),
      ).toBe(true);
    });
  });

for (const viewport of [
  {width: 320, height: 256},
  {width: 568, height: 290},
])
  test(`in a window ${viewport.width} by ${viewport.height} px, a step scrolls whole from its name to its last category, and the next one starts at its top`, async ({
    page,
    bankData,
  }) => {
    await bankData(market());
    const walk = await openFromList(page, viewport);
    await expect(walk.merchant(MARKET)).toBeInViewport();
    await walk.header.hover();
    await page.mouse.wheel(0, 40);
    await expect(walk.amount).toBeInViewport({ratio: 0.9});
    await page.mouse.wheel(0, 2000);
    await expect(walk.allCategories).toBeInViewport({ratio: 0.9});
    await expect(walk.skip).toBeInViewport({ratio: 0.9});
    await walk.skip.click();
    await expect(walk.merchant('City Transit')).toBeInViewport({ratio: 0.9});
  });

test('a step starts at its top, also when All categories was pressed just before', async ({
  page,
  bankData,
}) => {
  await bankData(market());
  const walk = await openFromList(page, PHONE);
  await atLargeText(page, async () => {
    const start = await boxOf(walk.header);
    await walk.allCategories.click();
    await walk.skip.click();
    await expect(walk.merchant('City Transit')).toBeVisible();
    await animationsSettled(walk.root);
    expect((await boxOf(walk.header)).y).toBe(start.y);
  });
});

test('Categorize keeps open over a reload with what is left, and closes from its button, Escape, a press outside and Back', async ({
  page,
  bankData,
}) => {
  await bankData(market());
  const walk = await openFromList(page, DESKTOP);
  const {categorize, rows} = transactionList(page);
  await walk.onTop(/^Shopping/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await page.reload();
  await expect(walk.left).toHaveText('3 payments left');
  await expect(walk.merchant('City Transit')).toBeVisible();

  const closings = [
    () => walk.close.click(),
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(5, 5),
    () => page.goBack(),
  ];
  for (const close of closings) {
    await close();
    await expect(walk.root).toHaveCount(0);
    await expect(filterChip(page, 'Uncategorized')).toBeVisible();
    await expect(rows).toHaveCount(3);
    await expect(categorize).toBeFocused();
    await categorize.click();
    await expect(walk.merchant('City Transit')).toBeVisible();
  }
});

test('a link straight to Categorize closes to the uncategorized rows, leaving no entry Back would reopen', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(PHONE);
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(50);
  await page.goto(LINK);
  const walk = categorizeWalk(page);
  await expect(walk.left).toHaveText('3 payments left');
  await walk.close.click();
  await expect(walk.root).toBeHidden();
  await expect(page).not.toHaveURL(/oneByOne/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(list.rows).toHaveCount(3);
  await page.goBack();
  await expect(page).not.toHaveURL(/uncategorized|oneByOne/);
  await expect(walk.root).toBeHidden();
  await expect(list.rows).toHaveCount(50);
});

async function expectCountBesideTitle({root, left}: ReturnType<typeof categorizeWalk>) {
  const title = await root.getByRole('heading', {level: 2}).evaluate((heading) => {
    const text = document.createRange();
    text.selectNodeContents(heading);
    return text.getBoundingClientRect().x;
  });
  const count = await boxOf(left);
  expect(count.x + count.width).toBeLessThanOrEqual(title);
}

function bulkName(index: number) {
  if (index % 3 === 0) return 'Example Bulk';
  return index === 1 ? 'Example Single' : 'Example Later';
}

test('Categorize opened again after closing starts from what is left', async ({page, bankData}) => {
  await bankData(market());
  const walk = await openFromList(page);
  await walk.onTop(/^Shopping/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await walk.close.click();
  await transactionList(page).categorize.click();
  await expect(walk.left).toHaveText('3 payments left');
  await expect(walk.merchant('City Transit')).toBeVisible();
  await expect(walk.previous).toBeDisabled();
});

test("a merchant's transactions that fail to load say so in Categorize and in the details, and Try again brings them", async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(market());
  let failing = true;
  await rateLimited(page, /\/bank-transactions\?.*merchantGroup/, {when: () => failing});
  const walk = await openFromList(page);
  const retry = async (scope: Locator) => {
    await expect(scope.getByText("Couldn't load this merchant's transactions")).toBeVisible();
    failing = false;
    await scope.getByRole('button', {name: 'Try again'}).click();
  };
  await walk.payments.click();
  await retry(walk.root);
  await expect(walk.alreadyIn('Shopping').getByRole('checkbox')).toHaveCount(1);

  failing = true;
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await details.merchantHistory.click();
  await retry(details.root);
  await expect(details.history).toHaveCount(5);
});

test('a merchant paid in two currencies shows its total in the main one, also when that changes during the step', async ({
  page,
  bankData,
}) => {
  test.slow();
  const paid = (amount: string, instructedAmount: string, instructedCurrency: string) =>
    open(0, '2026-11-10', 'Example Kiosk', {amount, instructedAmount, instructedCurrency});
  await bankData({
    accounts: [
      {name: 'Example Euro Account', transactions: [paid('-10.00', '11.00', 'USD')]},
      {
        name: 'Example Dollar Account',
        currency: 'USD',
        transactions: [paid('-11.00', '10.00', 'EUR')],
      },
    ],
  });
  const laterSync = () => bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});
  await chooseCurrencyElsewhere(page, 'EUR');
  await laterSync();
  await page.clock.setFixedTime(TODAY);
  await page.goto(LINK);
  const walk = categorizeWalk(page);
  await expect(walk.payments).toHaveText('2 payments');
  await expect(walk.amount).toHaveText('-€20.00');

  await chooseCurrencyElsewhere(page, 'USD');
  await refocus(page);
  await expect(walk.amount).toHaveCount(0);
  await expect(walk.payments).toHaveText('2 payments');
  await laterSync();
  await expect(walk.amount).toHaveText('-$22.00', {timeout: 10_000});
});

test('a save past 500 payments that is refused halfway says how many it left, and pressing again sends only what is not stored there', async ({
  page,
  bankData,
}) => {
  test.slow();
  for (let from = 0; from < 700; from += 350)
    await bankData({
      accounts: [
        {
          transactions: Array.from({length: 350}, (_, index) =>
            open(from + index, '2026-11-08', 'Example Bulk'),
          ),
        },
      ],
    });
  const SAVE = '**/bank-transactions/bulk-category';
  const when = (request: Request) =>
    (request.postDataJSON() as BankTransactionBulkCategoryUpdate).transactionIds?.length === 200;
  await errorReply(page, SAVE, {...REFUSED, times: 1, when});
  const filings = recordFilings(page);
  await page.clock.setFixedTime(TODAY);
  await page.goto(LINK);
  const walk = categorizeWalk(page);
  const groceries = walk.categories.getByRole('option', {name: /^Groceries/});
  await groceries.click();
  await expect(groceries).toContainText("Couldn't categorize 200 of 700 payments. Try again.");
  await walk.skip.click();
  await expect(walk.root.getByRole('heading', {name: '200 payments skipped'})).toBeVisible();
  await expect(walk.whereItWent).toContainText('Groceries · 500 payments');
  await walk.whereItWent.getByRole('button').click();
  const allDone = walk.root.getByRole('heading', {name: 'All done'});
  await pressUntil(groceries, allDone);
  expect(filings.map(({ids}) => ids.length)).toEqual([500, 200]);

  await rateLimited(page, SAVE, {times: 1, when});
  await walk.whereItWent.getByRole('button').click();
  await walk.allCategories.click();
  const shopping = walk.categories.getByRole('option', {name: /^Shopping/});
  await shopping.click();
  await expect(shopping).toContainText(
    "Couldn't categorize 200 of 700 payments. Try again in about 30 seconds.",
  );
  await pressUntil(walk.next, allDone);
  await walk.whereItWent.getByRole('button').click();
  await pressUntil(walk.onTop(/^Groceries/), allDone);
  await expect(walk.whereItWent).toContainText('Groceries · 700 payments');
  expect(filings.slice(2).map(({ids, category}) => [ids.length, category])).toEqual([
    [500, 'SHOPPING'],
    [500, 'GROCERIES'],
  ]);
});

test('Categorize offers every payment once past the first thousand, each merchant whole', async ({
  page,
  bankData,
}) => {
  test.slow();
  for (let from = 0; from < 1050; from += 350)
    await bankData({
      accounts: [
        {
          transactions: Array.from({length: 350}, (_, index) =>
            open(from + index, '2026-11-08', bulkName(from + index)),
          ),
        },
      ],
    });
  const filings = recordFilings(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize(PHONE);
  await page.goto(LINK);
  const walk = categorizeWalk(page);
  await expect(walk.left).toHaveText('1,050 payments left');
  await expect(walk.merchant('Example Later')).toBeVisible();
  await expect(walk.payments).toHaveText('699 payments');
  await page.setViewportSize({width: 320, height: 568});
  await atLargeText(page, () => expectCountBesideTitle(walk));
  await walk.category('Groceries').click();
  await expect(walk.merchant('Example Bulk')).toBeVisible();
  await expect(walk.payments).toHaveText('350 payments');
  await walk.category('Shopping').click();
  await expect(walk.merchant('Example Single')).toBeVisible();
  await walk.category('Travel').click();
  await expect(walk.root.getByRole('heading', {name: 'All done'})).toBeVisible();
  expect(new Set(filings.flatMap(({ids}) => ids)).size).toBe(1050);
  expect(filings.map(({ids}) => ids.length)).toEqual([500, 199, 350, 1]);
});

const WORST_PAYEE = 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio';
const WORST_DESCRIPTION =
  'SEPA OVERBOEKING IBAN: NL91ABNA0417164300 BIC: ABNANL2A NAAM: ALEKSANDRA WISNIEWSKA-KOWALCZYK INTERIOR DESIGN OMSCHRIJVING: FACTUUR 2026-000123456789/RENOVATIE';
const SUGGESTED: BankTransactionCategory[] = [
  'TAXES_AND_GOVERNMENT',
  'HOUSING_AND_UTILITIES',
  'GIFTS_AND_DONATIONS',
];

const STEPS = [
  WORST_PAYEE,
  '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789',
  'Jo',
];

const worstCaseData = (): TestBankDataRequest => ({
  bankName: 'Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost',
  accounts: [
    {
      alias: 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
      transactions: [
        {
          amount: '-12345678.90',
          bookingDate: '2026-11-10',
          description: WORST_DESCRIPTION,
          counterpartyName: WORST_PAYEE,
          note: 'Deposit for the renovation, to be settled against the final invoice in spring',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          categorySuggestions: SUGGESTED,
        },
        {
          amount: '-12345678.90',
          currency: 'CHF',
          instructedAmount: '-13234567.89',
          instructedCurrency: 'EUR',
          bookingDate: '2026-11-08',
          description: 'Jo',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          leftOutOfTotals: true,
        },
        ...Array.from({length: 5}, (_, other) => ({
          amount: '-12345678.90',
          bookingDate: '2026-10-01',
          description: WORST_DESCRIPTION,
          counterpartyName: WORST_PAYEE,
          category: other < 3 ? ('SHOPPING' as const) : ('TAXES_AND_GOVERNMENT' as const),
          categoryStatus: 'COMPLETED' as const,
          categorySource: 'AI' as const,
        })),
      ],
    },
    {
      name: 'Savings',
      transactions: [
        {
          amount: '98765432.10',
          bookingDate: '2026-11-09',
          description: '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          categorySuggestions: SUGGESTED,
        },
      ],
    },
    {
      name: 'Closed account',
      isActive: false,
      transactions: [
        {
          amount: '-1234567.89',
          currency: 'SEK',
          instructedAmount: '-108642.17',
          instructedCurrency: 'EUR',
          bookingDate: '2026-11-09',
          description: 'Café 🍕 東京ラーメン',
          category: 'HOUSING_AND_UTILITIES',
          categoryStatus: 'SKIPPED',
          categorySource: null,
        },
      ],
    },
  ],
});

for (const viewport of [{width: 320, height: 568}, PHONE, {width: 1000, height: 700}, DESKTOP])
  for (const theme of ['light', 'dark'] as const)
    test(`at ${viewport.width}px in the ${theme} theme, Categorize holds the longest names and amounts at one header height, at 150% text too`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await bankData(worstCaseData());
      await page.clock.setFixedTime(TODAY);
      await page.setViewportSize(viewport);
      await storeTheme(page, theme);
      await page.goto(LINK);
      const walk = categorizeWalk(page);
      await expect(walk.merchant(WORST_PAYEE)).toBeVisible();
      await expectTheme(page, theme);
      await animationsSettled(walk.root);
      await expectOnPaper(walk.root);
      const runsPast = (scope: Locator) =>
        scope.evaluate((root) => {
          const bounds = root.getBoundingClientRect();
          return [...root.querySelectorAll<HTMLElement>('*')]
            .filter((element) => element.offsetParent && !element.closest('.sr-only'))
            .filter((element) => {
              const box = element.getBoundingClientRect();
              return box.left < bounds.left - 1 || box.right > bounds.right + 1;
            })
            .map((element) => element.textContent.slice(0, 40));
        });
      const fits = async () => {
        await animationsSettled(walk.root);
        expect(await runsPast(walk.root)).toEqual([]);
        expect(await brokenAmounts(walk.root)).toEqual([]);
        await expectCountBesideTitle(walk);
        for (const action of [walk.previous, walk.skip.or(walk.next)])
          await expect(action).toBeInViewport({ratio: 1});
        const [header, amount] = [await boxOf(walk.header), await boxOf(walk.amount)];
        return [header.height, amount.y - header.y, amount.height].map(Math.round).join(' ');
      };
      const heights = async () => {
        const seen = [await fits()];
        for (let step = 0; step < 2; step++) {
          await pressUntil(walk.skip.or(walk.next), walk.merchant(STEPS[step + 1]));
          seen.push(await fits());
        }
        for (let step = 0; step < 2; step++)
          await pressUntil(walk.previous, walk.merchant(STEPS[1 - step]));
        expect(
          new Set(seen).size,
          `header height, place and height of the amount: ${seen.join(', ')}`,
        ).toBe(1);
      };
      await heights();
      await atLargeText(page, heights);
    });
