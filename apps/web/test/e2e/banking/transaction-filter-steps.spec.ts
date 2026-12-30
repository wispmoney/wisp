import type {Locator} from '@playwright/test';
import {
  BANK_TRANSACTION_CATEGORIES,
  type BankLogo,
  type MerchantGroupsResponse,
} from '@wisp/contracts';

import {history, paying, shopRow} from '../../data/test-bank-data.data';
import {
  API_URL,
  expect,
  filterPanel,
  sortMenu,
  test,
  transactionDetails,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {
  errorReply,
  holdRequests,
  mockApi,
  rateLimited,
  transformBankConnections,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {pauseInstalledClock} from '../../utils/clock';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {openHistory, openLayer} from '../../utils/transaction-filters';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const GONE_MERCHANT = `b_${'0'.repeat(32)}`;
const MERCHANTS = /\/merchants(\?|$)/;

const watchHeights = (layer: Locator) =>
  layer.evaluateHandle((element) => {
    const heights = new Set<number>();
    const look = () => {
      heights.add(Math.round(element.getBoundingClientRect().height));
      requestAnimationFrame(look);
    };
    look();
    return heights;
  });

for (const [screen, viewport] of Object.entries({
  phone: {width: 390, height: 844},
  desktop: {width: 1440, height: 900},
}))
  test(`on a ${screen}, Merchant asks for its list as Filters opens, and keeps one height through grey rows, a failure, being offline and the answer`, async ({
    page,
    context,
    bankData,
  }) => {
    test.slow();
    await bankData({
      accounts: [
        {
          transactions: [
            paying('Example Bakery', '-500.00'),
            paying('Example Bookshop', '-400.00'),
          ],
        },
      ],
    });
    let failing = true;
    await errorReply(page, MERCHANTS, {status: 404, when: () => failing});
    const release = await holdRequests(page, MERCHANTS);
    const {root, facet} = filterPanel(page);
    let heights;
    try {
      await openHistory(page, viewport);
      await openLayer(page);
      await expect.poll(() => release.held.length).toBe(1);
      await facet('Merchant').click();
      const loading = root.getByRole('status').filter({hasText: 'Loading merchants…'});
      await expect(loading).toBeVisible();
      await animationsSettled(root);
      heights = await watchHeights(root);
    } finally {
      release();
    }
    await expect(root.getByRole('alert')).toHaveText("Couldn't load merchants.");
    expect(await countAfterToasts(page, page.getByText("Couldn't load merchants."))).toBe(1);
    await context.setOffline(true);
    const search = root.getByRole('combobox', {name: 'Find merchant'});
    await search.fill('bakery');
    await expect(root.getByRole('alert')).toHaveText("Couldn't load merchants. You're offline.");
    expect(await countAfterToasts(page, page.getByText("Couldn't load merchants."))).toBe(1);
    failing = false;
    await context.setOffline(false);
    await expect(root.getByRole('option')).toHaveText(['Example Bakery']);
    await root.getByRole('button', {name: 'Clear search', exact: true}).click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(root.getByRole('option')).toHaveText(['Example Bakery', 'Example Bookshop']);
    await search.fill('nothing');
    await expect(root.getByText('No merchant called "nothing"')).toBeVisible();
    await root.getByRole('button', {name: 'Clear search', exact: true}).last().click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(root.getByRole('option')).toHaveText(['Example Bakery', 'Example Bookshop']);
    expect(await heights.evaluate((seen) => [...seen])).toHaveLength(1);
  });

for (const [screen, viewport] of Object.entries({
  phone: {width: 390, height: 844},
  desktop: {width: 1440, height: 900},
}))
  test(`on a ${screen}, Tags with two tags is as tall as Category, also while a name is typed`, async ({
    page,
    bankData,
  }) => {
    const tags = [
      {name: 'Example trip', color: 'blue' as const},
      {name: 'Example town', color: 'teal' as const},
    ];
    await bankData({
      accounts: [{transactions: [{...paying('Example Bakery', '-5.00'), tags}]}],
    });
    await openHistory(page, viewport);
    const layer = await openLayer(page);
    await layer.open('Category');
    await animationsSettled(layer.root);
    const {height} = await boxOf(layer.root);
    await layer.open('Tags');
    await expect(layer.root.getByRole('option')).toHaveCount(2);
    await animationsSettled(layer.root);
    const heights = await watchHeights(layer.root);
    const search = layer.root.getByRole('combobox', {name: 'Find tag'});
    await search.fill('trip');
    await expect(layer.root.getByRole('option')).toHaveCount(1);
    await search.fill('nothing');
    await expect(layer.root.getByText('No tag called "nothing"')).toBeVisible();
    expect(await heights.evaluate((seen) => [...seen])).toEqual([Math.round(height)]);
  });

for (const more of [0, 8])
  test(`with ${2 + more} accounts, each has its bank’s logo, or its initials without one, and a logo that arrives or fails moves nothing`, async ({
    page,
    bankData,
  }) => {
    const logo = 'https://enablebanking.com/brands/NL/Example-Bank/';
    await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: logo});
    let failing = false;
    const release = await holdRequests(page, logo, {
      then: (route) =>
        failing
          ? route.abort()
          : route.fulfill({
              contentType: 'image/svg+xml',
              body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40"/></svg>',
            }),
    });
    const {root: panel} = filterPanel(page);
    const markOf = (name: string) =>
      panel
        .locator('[aria-pressed], [role="option"]')
        .filter({hasText: name})
        .getByTestId('account-bank-logo');
    const marks = [markOf('Example Current'), markOf('Example Card')];
    const image = marks[0].locator('img');
    const places = () => Promise.all([...marks, panel].map(boxOf));
    let before;
    try {
      await bankData({
        bankName: 'Example Bank',
        accounts: [
          {name: 'Example Current', transactions: history()},
          ...Array.from({length: more}, (_, index) => ({name: `Example ${index + 1}`})),
        ],
      });
      await bankData({
        statementFiles: true,
        accounts: [{name: 'Example Card', bankName: 'Sample Savings'}],
      });
      await openHistory(page);
      await filterPanel(page).open('Account');
      await expect(marks[1]).toHaveText('SS');
      await animationsSettled(panel);
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      before = await places();
    } finally {
      release();
    }
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    expect(layoutShifts(before, await places())).toEqual([]);

    failing = true;
    await page.reload();
    await filterPanel(page).open('Account');
    await expect(marks[0]).toHaveText('EB');
    await animationsSettled(panel);
    expect(layoutShifts(before, await places())).toEqual([]);
  });

for (const width of [1440, 390, 320])
  test(`at ${width}px Exact asks for one amount, in the place and size At least had, with the currency's sign in the field`, async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width, height: 844});
    const layer = await openLayer(page);
    await layer.open('Amount');
    await animationsSettled(layer.root);
    const {root} = layer;
    const atLeast = root.getByRole('textbox', {name: 'At least'});
    await expect(atLeast).toHaveAccessibleName('At least €');
    const before = await Promise.all([atLeast, root].map(boxOf));
    await root.getByRole('tab', {name: 'Exact'}).click();
    await expect(root.getByRole('textbox')).toHaveCount(1);
    const exact = root.getByRole('textbox', {name: 'Amount'});
    await expect(exact).toHaveAccessibleName('Amount €');
    expect(layoutShifts(before, await Promise.all([exact, root].map(boxOf)))).toEqual([]);
    await exact.fill('10');
    await layer.close();
    await expect(transactionList(page).chips).toHaveText(['€10']);

    await layer.open('Amount');
    await layer.reset.click();
    await layer.back.click();
    await expect(layer.facet('Amount')).toHaveText('AmountAny');
    await expect(layer.reset).toHaveAttribute('aria-disabled', 'true');
  });

test('a chosen merchant the list leaves out fails the list with Try again, offline or refused, and shows on top of it once it loads', async ({
  page,
  context,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          ...Array.from({length: 50}, (_, index) =>
            paying(
              `Example ${String.fromCharCode(65 + (index % 25), 65 + index / 25)} Store`,
              '-2.00',
            ),
          ),
          paying('Example Payer', '1200.00'),
        ],
      },
    ],
  });
  const answer = await page.request.get(`${API_URL}/merchants?search=payer`);
  const [{id}] = ((await answer.json()) as MerchantGroupsResponse).merchants;
  let failing = true;
  await openHistory(page);
  const layer = filterPanel(page);
  const root = await layer.open('Merchant');
  await expect(root.getByRole('option')).toHaveCount(50);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(root).toBeHidden();
  await context.setOffline(true);
  await page.evaluate(
    (url) => window.history.pushState(null, '', url),
    `/transactions?merchantGroup=${id}`,
  );
  await layer.open('Merchant');
  await expect(root.getByRole('alert')).toHaveText("Couldn't load merchants. You're offline.");
  expect(await countAfterToasts(page, page.getByText("Couldn't load merchants."))).toBe(1);
  await rateLimited(page, `**/merchants/${id}`, {when: () => failing});
  await context.setOffline(false);
  await expect(root.getByRole('alert')).toContainText('Too many requests');
  await expect(root.getByRole('option')).toHaveCount(0);
  failing = false;
  await root.getByRole('button', {name: 'Try again'}).click();
  await expect(root.getByRole('option')).toHaveCount(51);
  await expect(root.getByRole('option', {selected: true})).toHaveText(['Example Payer']);
  await expect(root.getByRole('option').first()).toHaveText('Example Payer');
});

test('with the merchants and the chosen one both refused, Try again loads both', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [paying('Example Payer', '1200.00')]}]});
  const answer = await page.request.get(`${API_URL}/merchants?search=payer`);
  const [{id}] = ((await answer.json()) as MerchantGroupsResponse).merchants;
  let failing = true;
  await rateLimited(page, MERCHANTS, {when: () => failing});
  await rateLimited(page, `**/merchants/${id}`, {when: () => failing});
  await page.goto(`/transactions?merchantGroup=${id}`);
  const root = await filterPanel(page).open('Merchant');
  await expect(root.getByRole('alert')).toContainText('Too many requests');
  failing = false;
  await root.getByRole('button', {name: 'Try again'}).click();
  await expect(root.getByRole('option', {selected: true})).toHaveText(['Example Payer']);
});

test('a chosen merchant that is gone leaves the others to choose from, also while it is asked for again', async ({
  page,
  context,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [paying('Example Payer', '1200.00')]}]});
  await page.goto(`/transactions?merchantGroup=${GONE_MERCHANT}`);
  const root = await filterPanel(page).open('Merchant');
  await expect(root.getByRole('option')).toHaveText(['Example Payer']);
  await expect(root.getByRole('alert')).toHaveCount(0);
  const release = await holdRequests(page, `**/merchants/${GONE_MERCHANT}`);
  try {
    for (const isOffline of [true, false]) await context.setOffline(isOffline);
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await nextFrames(page);
    await expect(root.getByRole('option')).toHaveText(['Example Payer'], {timeout: 1});
  } finally {
    release();
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const)
  test(`with motion set to ${reducedMotion}, a double click on Sort by only opens it inside the three-dots menu in its place, Back, Escape and a press outside return to its row, and the button closes it`, async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await page.emulateMedia({reducedMotion});
    await openHistory(page, {width: 1440, height: 844});
    const sort = sortMenu(page);
    const {menu} = transactionsMenu(page);
    const back = sort.root.getByRole('button', {name: 'Back', exact: true});
    const place = async (layer: Locator) => {
      await animationsSettled(layer);
      const {x, y, width} = await boxOf(layer);
      return {top: y, right: x + width};
    };
    const button = await boxOf(sort.more);
    await sort.more.click();
    const before = await place(menu);
    await sort.item.click({clickCount: 3});
    const movement = await sort.root
      .locator('[data-step]')
      .evaluate((step) => getComputedStyle(step).animationName);
    expect(movement).toBe({'no-preference': 'in-from-right', reduce: 'none'}[reducedMotion]);
    await expect(sort.heading).toBeFocused();
    await expect(page).not.toHaveURL(/sort/);
    expect(layoutShifts(before, await place(sort.root))).toEqual([]);
    await back.click();
    await expect(sort.item).toBeFocused();
    expect(layoutShifts(before, await place(menu))).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(sort.heading).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sort.item).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(sort.more).toBeFocused();

    await sort.open();
    await animationsSettled(sort.root);
    await page.mouse.click(400, 700);
    await expect(sort.item).toBeFocused();
    await sort.item.click();
    await animationsSettled(sort.root);
    await page.mouse.click(button.x + 5, button.y + 5);
    await expect(sort.root).toBeHidden();
    await expect(menu).toBeHidden();
    await expect(page).not.toHaveURL(/transactionId=|sort/);
  });

test('on a computer a double click on a filter with a short step opens it, though its second press lands outside', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page, {width: 1440, height: 844});
  const {facet, heading, back} = await openLayer(page);
  for (const title of ['Tags', 'Category source']) {
    await facet(title).dblclick();
    await expect(heading(title)).toBeFocused();
    await back.click();
    await expect(heading('Filters')).toBeVisible();
  }
});

test('on a computer the three-dots menu goes by arrow keys, Shift+Tab in Sort by reaches Back, and Tab stays inside', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page, {width: 1440, height: 844});
  const sort = sortMenu(page);
  const {menu, select, tags} = transactionsMenu(page);
  const back = sort.root.getByRole('button', {name: 'Back', exact: true});
  const close = sort.root.getByRole('button', {name: 'Close', exact: true});
  await sort.more.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('heading')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sort.item).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(select).toBeFocused();
  await page.keyboard.press('End');
  await expect(tags).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(sort.heading).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(back).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await animationsSettled(sort.root);
  await page.keyboard.press('Tab');
  await expect(sort.orders.first()).toBeFocused();
  await sort.orders.last().focus();
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
});

test('in a low window the last option of the three-dots menu is clear of the fade while End is still held down', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page, {width: 1440, height: 280});
  const sort = sortMenu(page);
  const {menu, tags} = transactionsMenu(page);
  await sort.more.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('heading')).toBeFocused();
  await animationsSettled(menu);
  const fade = menu.locator('[data-edge-fade=bottom][data-on]');
  await expect(fade).toHaveCount(1);
  // WebKit: reports a scroll frames after it happened, so here the report never comes.
  await page.evaluate(() =>
    window.addEventListener('scroll', (event) => event.stopImmediatePropagation(), true),
  );
  await page.keyboard.down('End');
  await expect(tags).toBeFocused();
  await expect(tags).toBeInViewport({ratio: 1});
  await expect(fade).toHaveCount(0);
  await page.keyboard.up('End');
});

test('a window made narrower and wide again keeps the open three-dots menu, its arrow keys and the way back from Sort by', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await openHistory(page, {width: 1440, height: 844});
  const sort = sortMenu(page);
  const {menu} = transactionsMenu(page);
  await sort.more.click();
  await expect(menu).toHaveAttribute('data-layer', 'popover');
  await page.setViewportSize({width: 390, height: 844});
  await expect(menu).toHaveAttribute('data-layer', 'sheet');
  await expect(menu.getByRole('heading')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sort.item).toBeFocused();
  await sort.item.click();
  await page.setViewportSize({width: 1440, height: 844});
  await expect(sort.root).toHaveAttribute('data-layer', 'popover');
  await sort.root.getByRole('button', {name: 'Back', exact: true}).click();
  await expect(sort.item).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('a category reached with Tab is in sight when the key is let go, also when its list was scrolled meanwhile', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 500});
    const {root, facet} = await openLayer(page);
    await facet('Category').click();
    await animationsSettled(root);
    const options = root.getByRole('option');
    await options.nth(12).focus();
    await page.keyboard.down('Tab');
    await expect(options.nth(13)).toBeFocused();
    await options.nth(12).hover();
    await page.mouse.wheel(0, -2000);
    await expect(options.nth(13)).not.toBeInViewport();
    await page.keyboard.up('Tab');
    await expect(options.nth(13)).toBeInViewport({ratio: 1});
  });

  test('two quick taps on Back go one step back', async ({page, bankData}) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 844});
    const {facet, heading, back} = await openLayer(page);
    for (const title of ['Category', 'Merchant']) {
      await facet(title).click();
      await expect(heading(title)).toBeVisible();
      await animationsSettled(page.locator('[data-step]').first());
      await back.dblclick();
      await expect(facet(title)).toBeFocused();
      await expect(heading('Filters')).toBeVisible();
    }
  });

  test('one tap on an option counts while its step still slides in, in Filters and in a transaction’s details', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 844});
    await page.addStyleTag({content: '[data-step] { animation-duration: 5s !important; }'});
    const tapWhileSliding = async (option: Locator) => {
      const {x, y, width, height} = await boxOf(option);
      const slides = page.locator('[data-step]').first();
      expect(await slides.evaluate((step) => step.getAnimations().length)).toBeGreaterThan(0);
      await page.touchscreen.tap(x + width / 2, y + height / 2);
    };
    await transactionList(page).rows.first().tap();
    const details = transactionDetails(page);
    await details.inTotals.tap();
    await tapWhileSliding(details.button(/^Left out/));
    await expect(details.inTotals).toHaveText('In totalsLeft out');
    await expect(details.inTotals.locator('svg')).toHaveCount(1);
    await details.close.tap();

    const filters = filterPanel(page);
    await filters.trigger.tap();
    await filters.facet('Category').tap();
    await tapWhileSliding(filters.option('Groceries'));
    await expect(filters.option('Groceries')).toHaveAttribute('aria-selected', 'true');
  });

  test('a second tap 150 ms after the one that opened a step chooses nothing there, and a tap on another option right after it counts', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 844});
    const filters = filterPanel(page);
    await filters.trigger.tap();
    await animationsSettled(filters.root);
    const middleOf = async (control: Locator) => {
      const {x, y, width, height} = await boxOf(control);
      return {x: x + width / 2, y: y + height / 2};
    };
    const spot = await middleOf(filters.facet('Category'));

    await pauseInstalledClock(page);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(filters.option('Groceries')).toBeVisible();
    const underFinger = await page.evaluate(
      ({x, y}) => document.elementFromPoint(x, y)?.closest('[role="option"]')?.textContent,
      spot,
    );
    expect(underFinger).toBeTruthy();
    expect(underFinger).not.toContain('Groceries');
    await page.clock.runFor(150);
    await page.touchscreen.tap(spot.x, spot.y);
    const other = await middleOf(filters.option('Groceries'));
    await page.touchscreen.tap(other.x, other.y);
    await page.clock.resume();

    await expect(filters.root.getByRole('option', {selected: true})).toHaveText(/^Groceries/);
  });

  test('Sort by is a step of the three-dots menu: Back, Escape and a press outside return to its row, and an order closes the sheet', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, {width: 390, height: 844});
    const sort = sortMenu(page);
    const back = sort.root.getByRole('button', {name: 'Back', exact: true});
    await sort.more.focus();
    await page.keyboard.press('Enter');
    await sort.item.press('Enter');
    await expect(sort.heading).toBeFocused();
    await back.press('Enter');
    await expect(sort.item).toBeFocused();
    await sort.item.press('Enter');
    await expect(sort.heading).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sort.item).toBeFocused();
    await sort.item.tap();
    await expect(sort.heading).toBeFocused();
    await animationsSettled(sort.root);
    await page.touchscreen.tap(195, 40);
    await expect(sort.item).toBeFocused();
    await sort.item.tap();
    await expect(sort.picked).toHaveText('Newest first');
    await back.tap();
    await sort.item.tap();
    await sort.order('Largest in first').tap();
    await expect(sort.root).toBeHidden();
    await expect(sort.more).toBeFocused();
    await expect(transactionList(page).chips).toHaveText(['Largest in first']);
    await sort.more.tap();
    await expect(sort.item).toHaveAccessibleName('Sort by Largest in first');
  });
});

test('a link with twenty categories takes one more in Filters, and the list shows their transactions', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {transactions: [shopRow(0, '2026-08-20', {amount: '10.00', category: 'TRANSFER_IN'})]},
    ],
  });
  const twenty = JSON.stringify(BANK_TRANSACTION_CATEGORIES.slice(0, 20));
  await openHistory(page, undefined, `?categories=${encodeURIComponent(twenty)}`);
  const layer = await openLayer(page);
  await layer.open('Category');
  await layer.option('Transfer in').click();
  await expect(layer.show).toHaveText('Show 1 transaction');
  await layer.close();
  await expect(transactionList(page).rows).toHaveCount(1);
});

test('while a merchant search waits, no match still names the search it belongs to', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [paying('Example Bakery', '-5.00')]}]});
  await openHistory(page);
  const root = await filterPanel(page).open('Merchant');
  const search = root.getByRole('combobox', {name: 'Find merchant'});
  const noMatch = root.getByText(/^No merchant called/);
  await search.fill('nothing');
  await expect(noMatch).toHaveText('No merchant called "nothing"');
  const release = await holdRequests(page, MERCHANTS);
  try {
    await search.fill('bakery');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(noMatch).toHaveText('No merchant called "nothing"');
  } finally {
    release();
  }
  await expect(root.getByRole('option')).toHaveText(['Example Bakery']);
  await expect(noMatch).toHaveCount(0);
});

test('Account opened from its chip says so when no account is left to choose', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({accounts: [{transactions: history()}]});
  await transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.map((account) => ({...account, isActive: false})),
    })),
  );
  const chosen = new URLSearchParams({bankAccountIds: JSON.stringify([bankAccounts[0].id])});
  await openHistory(page, undefined, `?${chosen}`);
  await page.getByRole('button', {name: /, edit Account$/i}).click();
  await expect(filterPanel(page).root).toContainText('No accounts to choose');
});
