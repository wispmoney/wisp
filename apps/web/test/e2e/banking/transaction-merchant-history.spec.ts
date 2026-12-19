import type {Page, Route} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {TODAY} from '../../data/test-bank-data.data';
import {STUDIO} from '../../data/transaction-worst-case.data';
import {expect, test, transactionDetails, transactionList} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';

test.use({timezoneId: 'Europe/Amsterdam'});

const MERCHANT = /\/merchants\/(?!ranking$)[^/?]+$/;
const MONTHS = /\/merchants\/[^/?]+\/periods\?/;

const studioPayment = (
  bookingDate: string,
  amount: string,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  counterpartyName: STUDIO,
  category: 'HOME_IMPROVEMENT',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  ...overrides,
});

const studioPayments = (): TestBankTransactionInput[] => [
  studioPayment('2026-11-10', '-12345678.90'),
  studioPayment('2026-10-13', '80.00', {category: 'REFUND'}),
  studioPayment('2026-09-15', '-45.00'),
  studioPayment('2025-12-01', '-20.00'),
];

const tooManyRequests = (route: Route) =>
  fulfillJson(route, {statusCode: 429, message: 'Too Many Requests'}, 429);

async function openStudioPayment(page: Page, at: Date = TODAY) {
  await page.clock.setFixedTime(at);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await transactionList(page).rows.first().getByRole('button').first().click();
  return transactionDetails(page);
}

test('a merchant’s history that fails to load says so once in History, keeps the payments around it, and loads on Try again', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: studioPayments()}]});
  let failing = true;
  let monthsFailed = 0;
  await page.route(MERCHANT, (route) => (failing ? tooManyRequests(route) : route.fallback()));
  await page.route(MONTHS, (route) => {
    if (!failing) return route.fallback();
    monthsFailed++;
    return tooManyRequests(route);
  });
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page);
  await expect(history.getByRole('alert')).toHaveCount(1);
  expect(monthsFailed).toBeGreaterThan(0);
  await expect(history.getByRole('alert')).toHaveCount(1);
  await expect(history.getByText("Couldn't load this merchant's totals")).toHaveCount(1);
  await expect(paymentsAround.getByRole('listitem').first()).toBeVisible();
  failing = false;
  await history.getByRole('button', {name: 'Try again'}).click();
  await expect(history.getByRole('alert')).toHaveCount(0);
  await expect(months.getByRole('row')).toHaveCount(13);
  await expect(merchant).toHaveText(`Merchant${STUDIO}3 payments · €12,345,743.90 since Dec 2025`);
});

test('a merchant’s months that fail to load say so once under its totals, and load on Try again', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: studioPayments()}]});
  let failing = true;
  await page.route(MONTHS, (route) => (failing ? tooManyRequests(route) : route.fallback()));
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page);
  const alert = history.getByRole('alert');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText("Couldn't load this merchant's months");
  await expect(merchant).toContainText('3 payments · €12,345,743.90 since Dec 2025');
  await expect(paymentsAround.getByRole('listitem').first()).toBeVisible();
  failing = false;
  await alert.getByRole('button', {name: 'Try again'}).click();
  await expect(alert).toHaveCount(0);
  await expect(months.getByRole('row')).toHaveCount(13);
});

test('a merchant’s first payment says so in History, with no months, and its merchant row counts the one payment', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: [studioPayment('2026-11-10', '-12345678.90')]}]});
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page);
  await expect(history.getByRole('heading', {name: `First payment to ${STUDIO}`})).toBeVisible();
  await expect(history).toContainText('Later ones will show up here.');
  await expect(months).toHaveCount(0);
  await expect(paymentsAround).toHaveCount(0);
  await expect(merchant).toContainText('1 payment · €12,345,678.90 since Nov 2026');
  await expectNoHorizontalOverflow(page);
});

test('while a merchant’s totals fail to load, its months wait under the one alert and its nearby payments still show', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: studioPayments()}]});
  await page.route(MERCHANT, (route) =>
    fulfillJson(route, {statusCode: 500, message: 'Internal Server Error'}, 500),
  );
  let monthsRead = 0;
  await page.route(MONTHS, (route) => {
    monthsRead++;
    return route.fallback();
  });
  const {history, months, paymentsAround} = await openStudioPayment(page);
  await expect(history.getByRole('alert')).toHaveCount(1);
  expect(monthsRead).toBeGreaterThan(0);
  await expect(months).toHaveCount(0);
  await expect(history.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
  await expect(paymentsAround.getByRole('listitem').first()).toBeVisible();
});

test('past midnight into a new month, a merchant’s months in History wait for the new month’s figures', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{transactions: [...studioPayments(), studioPayment('2026-12-01', '-45.00')]}],
  });
  await page.clock.install({time: new Date('2026-11-30T23:59:30+01:00')});
  await page.setViewportSize({width: 1440, height: 900});
  const held: (() => void)[] = [];
  const newMonth: URLSearchParams[] = [];
  await page.route(MONTHS, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('asOf') !== '2026-12-01') return route.fallback();
    newMonth.push(query);
    await new Promise<void>((resolve) => held.push(resolve));
    return route.fallback();
  });
  await page.goto('/transactions');
  const list = transactionList(page);
  await list.rows.filter({hasText: '-€12,345,678.90'}).getByRole('button').first().click();
  const {history, months} = transactionDetails(page);
  await expect(months.getByRole('row')).toHaveCount(13);
  try {
    await page.clock.fastForward(60_000);
    await expect.poll(() => held.length).toBe(1);
    expect(newMonth[0].get('from')).toBe('2026-01-01');
    await expect(history.getByRole('status', {name: 'Loading months'})).toBeVisible();
    await expect(months).toHaveCount(0);
  } finally {
    held.forEach((release) => release());
  }
  await expect(months.getByRole('row').last().locator('th, td')).toHaveText([
    'December 2026 so far',
    '€45.00',
    '1 payment',
  ]);
  await expect(months.getByRole('row').nth(11).locator('th, td')).toHaveText([
    "November 2026, this payment's month",
    '€12,345,678.90',
    '1 payment',
  ]);
});

test.describe('on a touch tablet with a keyboard', () => {
  test.use({viewport: {width: 1024, height: 768}, hasTouch: true});

  test('the category list marks the option Enter picks once its search has focus', async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: [
            ...studioPayments().slice(0, 2),
            studioPayment('2026-09-15', '-45.00', {category: 'NEEDS_REVIEW'}),
          ],
        },
      ],
    });
    await page.clock.setFixedTime(TODAY);
    await page.goto('/transactions');
    await transactionList(page).rows.nth(2).getByRole('button').first().click();
    await transactionDetails(page).category.click();
    const search = page.getByPlaceholder('Search categories…');
    await expect(search).not.toBeFocused();
    const marked = page.getByRole('option', {selected: true});
    await expect.poll(() => rowTint(marked)).toBe('none');
    await search.focus();
    await expect(marked).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => rowTint(marked)).toBe('hover');
    await expect(marked).toHaveCSS('outline-style', 'solid');
  });
});
