import type {Locator, Page} from '@playwright/test';

import {
  BURGER,
  MERCHANTS_NOW,
  burgerPayment,
  burgerYear,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {expect, merchantDetails, merchantPanel, paymentDetails, test} from '../../fixtures';
import {
  expectFailedPageRetried,
  failLaterPages,
  fulfillError,
  holdRequests,
} from '../../utils/api-mocks';
import {merchantIdOf} from '../../utils/insights';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  isInScroller,
} from '../../utils/layout';
import {barFills, chartBars, inspectBar, panelChart, themeColour} from '../../utils/panel-chart';
import {paymentPath} from '../../utils/payment-details';
import {countAfterToasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const UNKNOWN_MERCHANT = `k_${'2'.repeat(32)}`;
const MERCHANT = /\/merchants\/(?!ranking)[^/?]+$/;

const transactionIdsOf = (links: Element[]) =>
  links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('transactionId'));

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(MERCHANTS_NOW);
});

test('a later page of a merchant’s transactions that fails keeps the listed ones and tries that page again', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    fetchedToday(
      Array.from({length: 25}, (_, index) =>
        burgerPayment(`2026-10-${String(25 - index).padStart(2, '0')}`, '-8.00'),
      ),
    ),
  );
  const merchant = await merchantIdOf(page, BURGER);
  const later = await failLaterPages(page, '**/bank-transactions?**', (params) => {
    const index = params.get('pagination[pageIndex]');
    return params.has('filter[merchantGroup]') && index && index !== '0' ? index : null;
  });
  await page.goto(`/trends?merchant=${merchant}`);
  const {transactions, transactionCount, items, rows} = merchantPanel(page);
  await expect(transactionCount).toHaveText('25 transactions');
  await expectFailedPageRetried(transactions, items, later, {loaded: 10, after: 20});
  expect(await rows.evaluateAll(transactionIdsOf)).toEqual(
    bankAccounts[0].transactionIds.slice(0, 20),
  );
});

test('a transaction that moves onto the next page while paging is listed once', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    fetchedToday(
      Array.from({length: 25}, (_, index) =>
        burgerPayment(`2026-10-${String(25 - index).padStart(2, '0')}`, '-8.00'),
      ),
    ),
  );
  const merchant = await merchantIdOf(page, BURGER);
  await page.goto(`/trends?merchant=${merchant}`);
  const {transactions, transactionCount, items, rows} = merchantPanel(page);
  await expect(transactionCount).toHaveText('25 transactions');
  await expect(items).toHaveCount(10);

  await bankData(fetchedToday([burgerPayment('2026-10-26', '-8.00')]));
  await transactions.getByRole('button', {name: 'Load more'}).click();
  await expect(items).toHaveCount(20);
  expect(await rows.evaluateAll(transactionIdsOf)).toEqual(
    bankAccounts[0].transactionIds.slice(0, 20),
  );
});

async function openBurger(page: Page) {
  const merchant = await merchantIdOf(page, BURGER);
  const periods: URLSearchParams[] = [];
  const listed: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith(`/merchants/${merchant}/periods`)) periods.push(url.searchParams);
    if (url.pathname.endsWith('/bank-transactions')) listed.push(url.searchParams);
  });
  await page.goto(`/trends?merchant=${merchant}`);
  return {merchant, periods, listed, details: merchantPanel(page)};
}

test.describe('a merchant opened from Trends on a phone', () => {
  test.use({viewport: {width: 375, height: 812}});

  test.beforeEach(async ({bankData}) => {
    await bankData(fetchedToday(burgerYear()));
  });

  test('leads with the total, then facts, folded statement names, periods and transactions', async ({
    page,
  }) => {
    const {details} = await openBurger(page);
    const name = details.name(BURGER);
    await expect(name).toBeVisible();
    await expect(details.total).toHaveText('€90.40');
    await expect(details.caption).toHaveText('Spent across 9 payments since Oct 2025');
    await expect(details.factLabels).toHaveText([
      'Average',
      'How often',
      'First payment',
      'Latest payment',
      'Refunded',
      'Not in totals',
    ]);
    await expect(details.factValues).toHaveText([
      '€11.16',
      'About monthly',
      '20 Oct 2025',
      '14 Oct 2026',
      '€10.00',
      '2 transactions without a converted amount',
    ]);
    await animationsSettled(details.root);
    const tops = await Promise.all(
      [
        details.total,
        name,
        details.caption,
        details.factLabels.first(),
        details.statementNames,
        details.overTime,
        details.transactions,
      ].map(async (part) => (await boxOf(part)).y),
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(details.names).toHaveCount(0);
  });

  test('unfolds its statement names, each with its payments', async ({page}) => {
    const {details} = await openBurger(page);
    await details.foldNames.click();
    await expect(details.foldNames).toHaveText('2 names on your statements');
    await expect(details.foldNames).toHaveAttribute('aria-expanded', 'true');
    await expect(details.names).toHaveCount(2);
    await expect(details.names.first()).toContainText(/^.+7 payments · last .+€72\.40$/);
    await expectNoHorizontalOverflow(page);
  });

  test('its chart puts an inspected month in the total', async ({page}) => {
    const {details} = await openBurger(page);
    const {overTime, readout, interval} = details;
    const name = details.name(BURGER);
    const surface = panelChart(overTime).locator('svg.recharts-surface');
    await expect(chartBars(overTime)).toHaveCount(2);
    const billFill = await themeColour(page, 'chart-primary');
    await expect.poll(() => barFills(overTime)).toEqual([billFill]);
    await animationsSettled(details.root);
    const chartTop = (await boxOf(surface)).y;
    await inspectBar(page, chartBars(overTime).first());
    await expect(details.total).toHaveText('€40.00');
    await expect(readout).toHaveText('Aug 2026');
    await expect(interval).toBeHidden();
    expect((await boxOf(surface)).y).toBe(chartTop);
    await expect(details.caption).toBeVisible();
    await inspectBar(page, chartBars(overTime).last());
    await expect(details.total).toHaveText('€30.40');
    await expect(readout).toHaveText('Oct 2026 so far');
    await name.hover();
    await expect(details.total).toHaveText('€90.40');
    await expect(readout).toHaveText('');
    await expect(interval).toBeVisible();
    await expect(
      overTime.getByRole('table', {name: 'Spending per month'}).getByRole('row'),
    ).toHaveCount(13);
  });

  test('its chart shows spending per year', async ({page}) => {
    const {details, periods} = await openBurger(page);
    const {overTime, interval} = details;
    await interval.getByRole('radio', {name: 'Year'}).click();
    await expect(overTime.getByRole('table', {name: 'Spending per year'})).toContainText('2026€70');
    await expectNoHorizontalOverflow(page);
    expect(
      periods.some(
        (params) => params.get('interval') === 'year' && params.get('to') === '2026-10-18',
      ),
    ).toBe(true);
  });

  test('lists its transactions newest first, and scrolls the drawer to the last one', async ({
    page,
  }) => {
    const {details, listed, merchant} = await openBurger(page);
    const name = details.name(BURGER);
    await expect(details.transactionCount).toHaveText('12 transactions');
    const {rows} = details;
    await expect(rows.first()).toContainText('14 Oct · Pending');
    await expect(rows.nth(1)).toContainText('12 Oct');
    await expect(rows.nth(1)).not.toContainText('Pending');
    expect(listed.some((params) => params.get('filter[merchantGroup]') === merchant)).toBe(true);
    await expectNoHorizontalOverflow(page);
    await animationsSettled(details.root);
    expect(await rowAndTile(rows)).toEqual({row: 60, tile: [36, 36]});
    const lastInDrawer = () => rows.last().evaluate(isInScroller);
    expect(await lastInDrawer()).toBe(false);
    await name.hover();
    await expect(async () => {
      if (!(await lastInDrawer())) await page.mouse.wheel(0, 360);
      expect(await lastInDrawer()).toBe(true);
    }).toPass();
  });

  test('the drawer becomes a side panel on a wide screen, with rows of the same size', async ({
    page,
  }) => {
    const {details} = await openBurger(page);
    await expect(details.rows.first()).toContainText('14 Oct · Pending');
    await page.setViewportSize({width: 1440, height: 900});
    await expect(page.getByRole('complementary', {name: 'Merchant'})).toBeVisible();
    await animationsSettled(details.root);
    expect(await rowAndTile(details.rows)).toEqual({row: 60, tile: [36, 36]});
  });

  test('opens all its transactions in Transactions under a filter chip', async ({page}) => {
    const {details, merchant} = await openBurger(page);
    await details.openInTransactions.click();
    await expect(page).toHaveURL(new RegExp(`/transactions\\?merchantGroup=${merchant}`));
    await expect(filterChip(page, BURGER)).toBeVisible();
  });
});

async function rowAndTile(rows: Locator) {
  const [row, tile] = await Promise.all([
    boxOf(rows.first()),
    boxOf(rows.first().getByTestId('merchant-logo-tile')),
  ]);
  return {row: row.height, tile: [tile.width, tile.height]};
}

test('a merchant without transactions shows not found', async ({page, bankData}) => {
  await bankData(fetchedToday(burgerYear()));
  await page.goto(`/trends?merchant=${UNKNOWN_MERCHANT}`);
  const panel = merchantPanel(page).root;
  await expect(panel.getByRole('heading', {name: 'Merchant not found'})).toBeVisible();
  await panel.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page).toHaveURL('/trends');
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
});

test('a merchant can be closed while it loads, and one that fails offers to try again or close, in the side sheet below 1024px', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 900, height: 768});
  const release = await holdRequests(page, MERCHANT, {
    then: (route) => fulfillError(route, 500),
  });
  await page.goto(`/trends?merchant=${UNKNOWN_MERCHANT}`);
  const panel = merchantPanel(page).root;
  try {
    await expect(panel.getByRole('img', {name: 'Loading merchant'})).toBeVisible();
    await expect(panel.getByRole('button', {name: 'Close merchant'})).toBeVisible();
  } finally {
    release();
  }
  await expect(panel.getByRole('heading', {name: "Couldn't load this merchant"})).toBeVisible();
  expect(await countAfterToasts(page, page.getByText("Couldn't load this merchant"))).toBe(1);
  await expect(panel.getByRole('button', {name: 'Try again'})).toBeVisible();
  await expect(panel).toHaveRole('dialog');
  await panel.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page).toHaveURL('/trends');
});

test('an invalid merchant id in the link opens Trends without it', async ({page, bankData}) => {
  await bankData(fetchedToday(burgerYear()));
  await page.goto('/trends?merchant=not-a-merchant');
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
  await expect(merchantPanel(page).root).toHaveCount(0);
});

async function expectFingerScrollsToLast(page: Page, sheet: Locator) {
  const {transactionCount, rows} = merchantDetails(sheet);
  await expect(transactionCount).toHaveText('12 transactions');
  await animationsSettled(sheet);
  const box = await boxOf(sheet);
  const lastInSheet = () => rows.last().evaluate(isInScroller);

  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const [from, to] = [box.y + box.height - 40, box.y + 120];
  const swipeUp = async () => {
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
    for (let step = 1; step <= 10; step++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x, y: from + ((to - from) * step) / 10}],
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  };

  expect(await lastInSheet()).toBe(false);
  await expect(async () => {
    if (!(await lastInSheet())) await swipeUp();
    expect(await lastInSheet()).toBe(true);
  }).toPass();
  expect((await boxOf(sheet)).y).toBe(box.y);
}

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
  test.skip(
    ({browserName}) => browserName !== 'chromium',
    'Touch gestures are sent with Chromium DevTools.',
  );

  test('a finger scrolls a merchant opened from Trends', async ({page, bankData}) => {
    await bankData(fetchedToday(burgerYear()));
    await page.goto(`/trends?merchant=${await merchantIdOf(page, BURGER)}`);
    await expectFingerScrollsToLast(page, merchantPanel(page).root);
  });

  test('a finger scrolls a merchant opened from transaction details', async ({page, bankData}) => {
    const {bankAccounts} = await bankData(fetchedToday(burgerYear()));
    await page.goto(
      await paymentPath(page, bankData, bankAccounts[0].transactionIds[0], MERCHANTS_NOW),
    );
    await paymentDetails(page).merchant.click();
    await expectFingerScrollsToLast(page, paymentDetails(page).root);
  });
});
