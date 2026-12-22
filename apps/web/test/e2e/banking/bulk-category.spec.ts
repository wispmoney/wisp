import type {Page} from '@playwright/test';
import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {API_URL, expect, rowParts, selectionDock, test, transactionList} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  dragFingerDown,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  pageScroller,
  storeTheme,
  swipeDrawerDown,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {transactionsUncategorized} from '../../utils/transaction-filters';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const BOOKSHOP_COUNT = 55;

const row = (
  bookingDate: string,
  amount: string,
  name: string,
  category: BankTransactionCategory,
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  description: name,
  counterpartyName: name,
  category,
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

async function openList(
  page: Page,
  bankData: BankData,
  {path = '/transactions', bookshops = BOOKSHOP_COUNT}: {path?: string; bookshops?: number} = {},
) {
  await bankData({
    accounts: [
      {
        transactions: [
          row('2026-09-20', '-4.50', 'Example Cafe', 'NEEDS_REVIEW'),
          row('2026-09-19', '-3.20', 'Example Cafe', 'NEEDS_REVIEW'),
          row('2026-09-18', '-5.10', 'Example Cafe', 'NEEDS_REVIEW'),
          row('2026-09-16', '-2.80', 'Example Bakery', 'NEEDS_REVIEW'),
          row('2026-09-15', '-23.40', 'Example Market', 'GROCERIES'),
          row('2026-09-12', '-6.00', 'Example Cafe', 'SHOPPING'),
          row('2026-09-08', '-4.00', 'Example Cafe', 'SHOPPING'),
          ...Array.from({length: bookshops}, (_, index) =>
            row(
              new Date(Date.UTC(2026, 7, 31 - index)).toISOString().slice(0, 10),
              '-12.00',
              'Example Bookshop',
              'SHOPPING',
            ),
          ),
          row('2025-03-10', '-60.00', 'Example Outfitter', 'TRAVEL'),
          row('2025-03-14', '20.00', 'Example Outfitter', 'REFUND'),
        ],
      },
    ],
  });
  await page.goto(path);
  const rows = transactionList(page).rows;
  await expect(rows).toHaveCount(Math.min(50, 9 + bookshops));
  return {
    cafeToCheck: [0, 1, 2].map((index) => rowParts(rows.nth(index))),
    cafeShopping: [5, 6].map((index) => rowParts(rows.nth(index))),
  };
}

const changeStep = (page: Page) => page.getByRole('region', {name: /^Change \d+ to /});
const categorySheet = (page: Page) => page.getByRole('dialog', {name: /^Category for \d+$/});

test('selects a range on desktop with Shift, then the 50 shown, offers every row, and Clear ends the selection', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {cafeToCheck} = await openList(page, bankData);
  const dock = selectionDock(page);
  await expect(dock.root).toHaveCount(0);
  await expect(cafeToCheck[0].open).toHaveAccessibleName(/^Example Cafe /);

  await cafeToCheck[0].root.hover();
  await cafeToCheck[0].select.click();
  await cafeToCheck[2].select.click({modifiers: ['Shift']});
  for (const cafe of cafeToCheck) await expect(cafe.select).toBeChecked();
  await expect(dock.summary).toHaveText(/^3 selected · -€[\d.]+$/);
  await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
  await expect(dock.summary).toContainText('50 selected');
  await expect(dock.root.getByRole('button', {name: /^Select all [\d,]+$/})).toBeVisible();
  await dock.clear.click();
  await expect(dock.root).toHaveCount(0);
});

test('on desktop, a row that leaves the selection closes the question which rows change', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {cafeToCheck} = await openList(page, bankData, {bookshops: 0});
  const dock = selectionDock(page);
  await cafeToCheck[0].root.hover();
  await cafeToCheck[0].select.click();
  await cafeToCheck[2].select.click({modifiers: ['Shift']});
  await expect(dock.summary).toContainText('3 selected');
  await dock.category.click();
  await page.getByRole('option', {name: 'Eating out'}).click();
  await expect(changeStep(page)).toBeVisible();
  await cafeToCheck[2].select.click();
  await expect(changeStep(page)).toBeHidden();
  await expect(dock.summary).toContainText('2 selected');
});

test('on desktop, a category for selected rows asks once which rows change, and updates the rows and the uncategorized count', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {cafeToCheck, cafeShopping} = await openList(page, bankData, {bookshops: 0});
  await expect(transactionsUncategorized(page, 4)).toBeVisible();
  const dock = selectionDock(page);
  await cafeToCheck[0].root.hover();
  await cafeToCheck[0].select.click();
  await cafeToCheck[2].select.click({modifiers: ['Shift']});
  await expect(dock.summary).toContainText('3 selected');
  await dock.category.click();
  await page.getByRole('option', {name: 'Eating out'}).click();

  const popup = page.getByRole('dialog', {name: 'Change category'});
  const step = popup.getByRole('region', {name: 'Change 3 to Eating out?'});
  await expect(step).toBeVisible();
  await expect(step).toContainText('2 more from Example Cafe can change too:');
  const others = step.getByRole('list', {name: 'Other transactions from these payees'});
  await expect(others.getByRole('listitem')).toHaveCount(2);
  await expect(others.getByRole('listitem').first()).toContainText('Shopping');
  await expect(step.getByRole('button', {name: 'Change all 5'})).toBeVisible();

  await step.getByRole('button', {name: 'Just these 3'}).click();
  await expect(page.getByText('Changed 3 to Eating out')).toBeVisible();
  await expect(step).toBeHidden();
  await expect(dock.root).toBeHidden();
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  for (const cafe of cafeToCheck) await expect(cafe.line).toHaveText('Eating out');
  for (const cafe of cafeShopping) await expect(cafe.line).toHaveText('Shopping');
  await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
});

test('selects every row the filters match, past the loaded ones, and changes them in one write', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await openList(page, bankData, {path: '/transactions?search=Example%20Bookshop'});
  const dock = selectionDock(page);
  const list = transactionList(page);
  const first = rowParts(list.rows.first());
  await first.root.hover();
  await first.select.click();
  await expect(dock.summary).toHaveText(/^1 selected · /);
  await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
  await expect(dock.summary).toHaveText(/^50 selected · /);
  await dock.root.getByRole('button', {name: `Select all ${BOOKSHOP_COUNT}`}).click();
  await expect(dock.summary).toHaveText(`All ${BOOKSHOP_COUNT} selected`);
  await list.loadMore.click();
  const bookshops = page.getByRole('checkbox', {name: 'Select Example Bookshop', exact: true});
  await expect(bookshops).toHaveCount(BOOKSHOP_COUNT);
  await expect(bookshops.and(page.getByRole('checkbox', {checked: true}))).toHaveCount(
    BOOKSHOP_COUNT,
  );

  await dock.category.click();
  await page.getByRole('option', {name: 'Entertainment'}).click();
  const step = page
    .getByRole('dialog', {name: 'Change category'})
    .getByRole('region', {name: `Change ${BOOKSHOP_COUNT} to Entertainment?`});
  await expect(step).toBeVisible();
  await expect(step).toContainText('No other transactions from these payees.');
  await step.getByRole('button', {name: `Change ${BOOKSHOP_COUNT}`}).click();

  await expect(page.getByText(`Changed ${BOOKSHOP_COUNT} to Entertainment`)).toBeVisible();
  await expect(dock.root).toBeHidden();
  await expect(list.rows).toHaveCount(BOOKSHOP_COUNT);
  for (const bookshop of await list.rows.all())
    await expect(rowParts(bookshop).line).toHaveText('Entertainment');
});

test('a change that more than 500 others could follow says the oldest one stays as it is', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await openList(page, bankData, {path: '/transactions?search=Example%20Bookshop', bookshops: 502});
  const first = rowParts(transactionList(page).rows.first());
  await first.root.hover();
  await first.select.click();
  await selectionDock(page).category.click();
  await page.getByRole('option', {name: 'Entertainment'}).click();
  const step = changeStep(page);
  await expect(step).toContainText('501 more from Example Bookshop can change too:');
  await expect(step).toContainText('The 1 older one stays as it is.');
  await expect(step.getByRole('button', {name: 'Just this one'})).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('Select picks rows by a tap and the category comes from a drawer', async ({
    page,
    bankData,
  }) => {
    await storeTheme(page, 'dark');
    const {cafeToCheck} = await openList(page, bankData, {bookshops: 0});
    await expectTheme(page, 'dark');
    await expect(transactionsUncategorized(page, 4)).toBeVisible();

    await page.getByRole('button', {name: 'More', exact: true}).tap();
    await page.getByRole('menuitem', {name: 'Select'}).tap();
    const dock = selectionDock(page);
    await expect(dock.summary).toHaveText('Select transactions');
    for (const cafe of cafeToCheck) await cafe.open.tap();
    await expect(dock.summary).toHaveText(/^3 selected · -€[\d.]+$/);
    await expect(dock.category).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await dock.category.tap();
    const sheet = categorySheet(page);
    await expect(sheet).toHaveAccessibleName('Category for 3');
    await animationsSettled(sheet);
    await expectOnCard(sheet);

    await sheet.getByRole('button', {name: 'Eating out'}).tap();

    const step = page.getByRole('dialog').getByRole('region', {name: 'Change 3 to Eating out?'});
    await expect(step).toBeVisible();
    await expect(step.getByRole('button', {name: 'Change all 5'})).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await step.getByRole('button', {name: 'Just these 3'}).tap();

    await expect(page.getByText('Changed 3 to Eating out')).toBeVisible();
    await expect(transactionsUncategorized(page, 1)).toBeVisible();
    await expect(cafeToCheck[1].root).toContainText('Eating out');
    await expect(dock.root).toHaveCount(0);
    await expect(transactionList(page).title).toBeVisible();
  });

  test('a dismissed category drawer keeps the page scroll and the selection', async ({
    page,
    bankData,
  }) => {
    const {cafeToCheck} = await openList(page, bankData);
    await page.getByRole('button', {name: 'More', exact: true}).tap();
    await page.getByRole('menuitem', {name: 'Select'}).tap();
    const dock = selectionDock(page);
    for (const cafe of cafeToCheck) await cafe.open.tap();
    await expect(dock.summary).toContainText('3 selected');

    const scrollTop = () => pageScroller(page).evaluate((scroller) => scroller.scrollTop);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 300));
    await expect.poll(scrollTop).toBeGreaterThan(0);
    const pageScroll = await scrollTop();
    await dock.category.tap();
    const sheet = categorySheet(page);
    await swipeDrawerDown(page, sheet);
    await expect(sheet).toBeHidden();
    expect(await scrollTop()).toBe(pageScroll);
    await expect(dock.summary).toContainText('3 selected');
    await dock.category.tap();
    await expect(sheet).toHaveAccessibleName('Category for 3');
  });

  test('a drag on the scrolled category drawer scrolls its list and keeps it open', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
    const {cafeToCheck} = await openList(page, bankData);
    await page.getByRole('button', {name: 'More', exact: true}).tap();
    await page.getByRole('menuitem', {name: 'Select'}).tap();
    await cafeToCheck[0].open.tap();
    await selectionDock(page).category.tap();
    const sheet = categorySheet(page);
    await animationsSettled(sheet);
    const choices = sheet.getByRole('list').first();
    const scrollListToBottom = () =>
      choices.evaluate((list) => {
        let scroller = list.parentElement!;
        while (scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!;
        scroller.scrollTop = scroller.scrollHeight;
        return scroller.scrollTop;
      });
    const listScrollTop = () =>
      choices.evaluate((list) => {
        let scroller = list.parentElement!;
        while (scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!;
        return scroller.scrollTop;
      });
    const listBottom = await scrollListToBottom();
    expect(listBottom).toBeGreaterThan(0);
    await animationsSettled(sheet);
    // Vaul: lets every touch scroll for its first half second open.
    await page.clock.setFixedTime(new Date(Date.now() + 1000));
    const sheetBox = await boxOf(sheet);
    await dragFingerDown(
      page,
      {x: sheetBox.x + sheetBox.width / 2, y: sheetBox.y + sheetBox.height / 2},
      200,
    );
    await expect.poll(listScrollTop).toBeLessThan(listBottom);
    await expect(sheet).toBeVisible();
  });

  test('a bulk change that fails after its drawer was swiped away toasts once', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
    const release = await holdRequests(page, `${API_URL}/bank-transactions/bulk-category`, {
      method: 'PATCH',
      then: (route) => fulfillError(route, 500),
    });
    await storeTheme(page, 'light');
    const {cafeToCheck} = await openList(page, bankData);
    await expectTheme(page, 'light');
    await page.getByRole('button', {name: 'More', exact: true}).tap();
    await page.getByRole('menuitem', {name: 'Select'}).tap();
    await cafeToCheck[0].open.tap();
    await selectionDock(page).category.tap();
    const sheet = categorySheet(page);
    await animationsSettled(sheet);
    await expectOnCard(sheet);
    await sheet.getByRole('button', {name: 'Eating out'}).tap();
    const step = changeStep(page);
    await step.getByRole('button', {name: 'Just this one'}).tap();
    try {
      await swipeDrawerDown(page, page.getByRole('dialog'));
      await expect(step).toBeHidden();
    } finally {
      release();
    }
    const failure = page.getByText("Couldn't save the categories. Nothing changed. Try again.");
    await expect(failure).toBeVisible();
    expect(await countAfterToasts(page, failure)).toBe(1);
  });
});
