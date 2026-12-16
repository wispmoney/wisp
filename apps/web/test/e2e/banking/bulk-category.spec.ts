import type {Page} from '@playwright/test';

import {BULK_CATEGORY_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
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

// Synthetic transactions seeded by the API's bulk category seed (scripts/seed-data/seed-bulk-category-data.ts).
const CAFE_TO_CHECK = [
  '00000000-0000-4000-8000-000000000301',
  '00000000-0000-4000-8000-000000000302',
  '00000000-0000-4000-8000-000000000303',
];
const CAFE_SHOPPING = [
  '00000000-0000-4000-8000-000000000306',
  '00000000-0000-4000-8000-000000000307',
];

// The seed's Example Bookshop rows: more than the list loads at once, all older than the rows above.
const BOOKSHOP_COUNT = 55;

/** Puts the three cafe rows back among the uncategorized rows and the bookshop rows in Shopping, so every attempt starts from the seed. */
async function restoreSeed(page: Page) {
  for (const id of CAFE_TO_CHECK) {
    const response = await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
      data: {category: 'NEEDS_REVIEW'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(response.status()).toBe(200);
  }
  const response = await page.request.patch(`${API_URL}/bank-transactions/bulk-category`, {
    data: {filter: {search: 'Example Bookshop'}, category: 'SHOPPING', scope: 'SELECTED'},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
}

const row = (page: Page, id: string) => page.getByTestId(`bank-transaction-row-${id}`);

test.describe('bulk category', () => {
  test.use({storageState: BULK_CATEGORY_USER_AUTH_FILE});

  test.beforeEach(async ({page}) => restoreSeed(page));

  test('selects a range on desktop, asks once which rows change, and updates the rows and the uncategorized count', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    await expect(transactionsUncategorized(page, 4)).toBeVisible();
    const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
    await expect(bar).toHaveCount(0);
    await expect(
      row(page, CAFE_TO_CHECK[0]).getByRole('button', {
        name: /^Example Cafe /,
      }),
    ).toBeVisible();

    await row(page, CAFE_TO_CHECK[0]).hover();
    await row(page, CAFE_TO_CHECK[0]).getByRole('checkbox', {name: 'Select Example Cafe'}).click();
    await row(page, CAFE_TO_CHECK[2])
      .getByRole('checkbox', {name: 'Select Example Cafe'})
      .click({modifiers: ['Shift']});
    for (const id of CAFE_TO_CHECK) {
      await expect(row(page, id).getByRole('checkbox')).toBeChecked();
    }
    await expect(bar.getByTestId('selection-summary')).toHaveText(/^3 selected · -€[\d.]+$/);
    await bar.getByRole('button', {name: 'Select 50 shown'}).click();
    await expect(bar.getByTestId('selection-summary')).toContainText('50 selected');
    await expect(bar.getByRole('button', {name: /^Select all [\d,]+$/})).toBeVisible();
    await bar.getByRole('button', {name: 'Clear the selection'}).click();
    await expect(bar).toHaveCount(0);
    await row(page, CAFE_TO_CHECK[0]).getByRole('checkbox', {name: 'Select Example Cafe'}).click();
    await row(page, CAFE_TO_CHECK[2])
      .getByRole('checkbox', {name: 'Select Example Cafe'})
      .click({modifiers: ['Shift']});
    await expect(bar).toContainText('3 selected');
    await bar.getByRole('button', {name: 'Category'}).click();
    await page.getByRole('option', {name: 'Eating out'}).click();
    await expect(page.getByTestId('bulk-category-step')).toBeVisible();
    await row(page, CAFE_TO_CHECK[2]).getByRole('checkbox').click();
    await expect(page.getByTestId('bulk-category-step')).toBeHidden();
    await expect(bar).toContainText('2 selected');
    await row(page, CAFE_TO_CHECK[2]).getByRole('checkbox').click();
    await bar.getByRole('button', {name: 'Category'}).click();
    await page.getByRole('option', {name: 'Eating out'}).click();

    const popup = page.getByRole('dialog', {name: 'Change category'});
    const step = popup.getByTestId('bulk-category-step');
    await expect(step.getByRole('heading')).toHaveText('Change 3 to Eating out?');
    await expect(step).toContainText('2 more from Example Cafe can change too:');
    const others = step.getByRole('list', {name: 'Other transactions from these payees'});
    await expect(others.getByRole('listitem')).toHaveCount(2);
    await expect(others.getByRole('listitem').first()).toContainText('Shopping');
    await expect(step.getByRole('button', {name: 'Change all 5'})).toBeVisible();

    await step.getByRole('button', {name: 'Just these 3'}).click();
    await expect(page.getByText('Changed 3 to Eating out')).toBeVisible();
    await expect(step).toBeHidden();
    await expect(bar).toBeHidden();
    await expect(transactionsUncategorized(page, 1)).toBeVisible();
    for (const id of CAFE_TO_CHECK) {
      await expect(row(page, id).getByTestId('ledger-row-category')).toHaveText('Eating out');
    }
    for (const id of CAFE_SHOPPING) {
      await expect(row(page, id).getByTestId('ledger-row-category')).toHaveText('Shopping');
    }
    await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
  });

  test('selects every row the filters match, past the loaded ones, and changes them in one write', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions?search=Example%20Bookshop');
    const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
    const count = bar.getByTestId('selection-summary');
    const first = page.getByTestId(/^bank-transaction-row-/).first();
    await first.hover();
    await first.getByRole('checkbox').click();
    await expect(count).toHaveText(/^1 selected · /);
    await bar.getByRole('button', {name: 'Select 50 shown'}).click();
    await expect(count).toHaveText(/^50 selected · /);
    await bar.getByRole('button', {name: `Select all ${BOOKSHOP_COUNT}`}).click();
    // Rows past the loaded ones have no amount here, so every matching row shows no total.
    await expect(count).toHaveText(`All ${BOOKSHOP_COUNT} selected`);
    await page.getByRole('button', {name: 'Load more'}).click();
    const checkboxes = page.getByRole('checkbox', {name: 'Select Example Bookshop'});
    await expect(checkboxes).toHaveCount(BOOKSHOP_COUNT);
    for (const checkbox of await checkboxes.all()) await expect(checkbox).toBeChecked();

    await bar.getByRole('button', {name: 'Category'}).click();
    await page.getByRole('option', {name: 'Entertainment'}).click();
    const step = page
      .getByRole('dialog', {name: 'Change category'})
      .getByTestId('bulk-category-step');
    await expect(step.getByRole('heading')).toHaveText(
      `Change ${BOOKSHOP_COUNT} to Entertainment?`,
    );
    await expect(step).toContainText('No other transactions from these payees.');
    await step.getByRole('button', {name: `Change ${BOOKSHOP_COUNT}`}).click();

    await expect(page.getByText(`Changed ${BOOKSHOP_COUNT} to Entertainment`)).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(page.getByTestId('ledger-row-category')).toHaveText(
      Array.from({length: BOOKSHOP_COUNT}, () => 'Entertainment'),
    );
  });

  test('on a phone, Select picks rows by a tap and the category comes from a drawer', async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await storeTheme(page, 'dark');
    await page.goto('/transactions');
    await expectTheme(page, 'dark');
    await expect(transactionsUncategorized(page, 4)).toBeVisible();

    await page.getByRole('button', {name: 'More', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Select'}).click();
    const count = page.getByTestId('selection-summary').filter({visible: true});
    await expect(count).toHaveText('Select transactions');
    for (const id of CAFE_TO_CHECK) {
      await row(page, id)
        .getByRole('button', {name: /^Example Cafe /})
        .click();
    }
    await expect(count).toHaveText(/^3 selected · -€[\d.]+$/);
    const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
    await expect(bar.getByRole('button', {name: 'Category'})).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const scrollTop = () => pageScroller(page).evaluate((scroller) => scroller.scrollTop);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 300));
    await expect.poll(scrollTop).toBeGreaterThan(0);
    const pageScroll = await scrollTop();
    await bar.getByRole('button', {name: 'Category'}).click();
    const sheet = page.getByTestId('bulk-category-sheet');
    await swipeDrawerDown(page, sheet);
    await expect(sheet).toBeHidden();
    expect(await scrollTop()).toBe(pageScroll);
    await expect(count).toContainText('3 selected');
    await bar.getByRole('button', {name: 'Category'}).click();
    await expect(sheet.getByRole('heading')).toHaveText('Category for 3');
    await animationsSettled(sheet);
    await expectOnCard(sheet);

    // The touch swipe goes through Chromium's DevTools protocol.
    if (browserName === 'chromium') {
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
      // vaul lets every touch scroll for its first half second open, so only a later drag tests its choice.
      await page.waitForTimeout(500);
      const sheetBox = await boxOf(sheet);
      await dragFingerDown(
        page,
        {x: sheetBox.x + sheetBox.width / 2, y: sheetBox.y + sheetBox.height / 2},
        200,
      );
      await expect.poll(listScrollTop).toBeLessThan(listBottom);
      await expect(sheet).toBeVisible();
    }
    await sheet.getByRole('button', {name: 'Eating out'}).click();

    const step = page.getByRole('dialog').getByTestId('bulk-category-step');
    await expect(step.getByRole('heading')).toHaveText('Change 3 to Eating out?');
    await expect(step.getByRole('button', {name: 'Change all 5'})).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await step.getByRole('button', {name: 'Just these 3'}).click();

    await expect(page.getByText('Changed 3 to Eating out')).toBeVisible();
    await expect(transactionsUncategorized(page, 1)).toBeVisible();
    await expect(row(page, CAFE_TO_CHECK[1])).toContainText('Eating out');
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
  });

  test('on a phone, a bulk change that fails after its drawer was swiped away toasts once', async ({
    page,
    browserName,
  }) => {
    // The drawer ignores Escape while it saves, so only a real swipe closes it then.
    test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API_URL}/bank-transactions/bulk-category`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await held;
      await route.fulfill({status: 500, json: {message: 'Internal server error'}});
    });
    await page.setViewportSize({width: 390, height: 844});
    await storeTheme(page, 'light');
    await page.goto('/transactions');
    await expectTheme(page, 'light');
    await page.getByRole('button', {name: 'More', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Select'}).click();
    await row(page, CAFE_TO_CHECK[0])
      .getByRole('button', {name: /^Example Cafe /})
      .click();
    const bar = page.getByRole('toolbar', {name: 'Selected transactions'});
    await bar.getByRole('button', {name: 'Category'}).click();
    const sheet = page.getByTestId('bulk-category-sheet');
    await animationsSettled(sheet);
    await expectOnCard(sheet);
    await sheet.getByRole('button', {name: 'Eating out'}).click();
    const step = page.getByRole('dialog').getByTestId('bulk-category-step');
    await step.getByRole('button', {name: /^Just these|^Change 1$/}).click();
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
