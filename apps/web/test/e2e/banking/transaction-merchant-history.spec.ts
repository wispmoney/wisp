import type {Page, Request} from '@playwright/test';
import type {
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {TODAY} from '../../data/test-bank-data.data';
import {STUDIO} from '../../data/transaction-worst-case.data';
import {expect, paymentDetails, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {boxOf, expectNoHorizontalOverflow, setTextSize} from '../../utils/layout';
import {paymentPath} from '../../utils/payment-details';
import {rowTint} from '../../utils/row-state';
import {startMonthOn} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const MERCHANT = /\/merchants\/(?!ranking$)[^/?]+$/;
const MONTHS = /\/merchants\/[^/?]+\/periods\?/;
const inNewMonth = (request: Request) =>
  MONTHS.test(request.url()) && new URL(request.url()).searchParams.get('asOf') === '2026-12-01';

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

const TOO_MANY_REQUESTS = {statusCode: 429, message: 'Too Many Requests'};

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

async function studioPaymentPath(
  page: Page,
  bankData: BankData,
  request: TestBankDataRequest,
  {index = 0, at = TODAY}: {index?: number; at?: Date} = {},
) {
  const {bankAccounts} = await bankData(request);
  return paymentPath(page, bankData, bankAccounts[0].transactionIds[index], at);
}

async function openStudioPayment(page: Page, bankData: BankData, request: TestBankDataRequest) {
  const path = await studioPaymentPath(page, bankData, request);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(path);
  return paymentDetails(page);
}

test('a merchant’s history that fails to load says so once in History, keeps the payments around it, and loads on Try again', async ({
  page,
  bankData,
}) => {
  let failing = true;
  let monthsFailed = 0;
  page.on('request', (request) => {
    if (failing && MONTHS.test(request.url())) monthsFailed++;
  });
  await rateLimited(page, MERCHANT, {body: TOO_MANY_REQUESTS, when: () => failing});
  await rateLimited(page, MONTHS, {body: TOO_MANY_REQUESTS, when: () => failing});
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page, bankData, {
    accounts: [{transactionsFetchedThrough: '2026-11-10', transactions: studioPayments()}],
  });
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
  let failing = true;
  await rateLimited(page, MONTHS, {body: TOO_MANY_REQUESTS, when: () => failing});
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page, bankData, {
    accounts: [{transactionsFetchedThrough: '2026-11-10', transactions: studioPayments()}],
  });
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
  const {history, months, merchant, paymentsAround} = await openStudioPayment(page, bankData, {
    accounts: [{transactions: [studioPayment('2026-11-10', '-12345678.90')]}],
  });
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
  const {history, months, paymentsAround} = await openStudioPayment(page, bankData, {
    accounts: [{transactions: studioPayments()}],
  });
  await errorReply(page, MERCHANT, {body: {statusCode: 500, message: 'Internal Server Error'}});
  let monthsRead = 0;
  page.on('request', (request) => {
    if (MONTHS.test(request.url())) monthsRead++;
  });
  await expect(history.getByRole('alert')).toHaveCount(1);
  expect(monthsRead).toBeGreaterThan(0);
  await expect(months).toHaveCount(0);
  await expect(history.getByRole('status', {name: 'Loading months'})).toHaveCount(0);
  await expect(paymentsAround.getByRole('listitem').first()).toBeVisible();
});

test('a merchant’s months in History run from the owner’s start day', async ({page, bankData}) => {
  await startMonthOn(page, 5);
  const {months} = await openStudioPayment(page, bankData, {
    accounts: [{transactionsFetchedThrough: '2026-11-18', transactions: studioPayments()}],
  });
  await expect(months.getByRole('row').last().locator('th, td')).toHaveText([
    /^5 Nov – 4 Dec so far, this payment's month$/,
    '€12,345,678.90',
    '1 payment',
  ]);
});

for (const {width, startDay, named, last, shown} of [
  {
    width: 320,
    startDay: 25,
    named: 'by their first day where the whole names do not fit',
    last: '25 Oct – 24 Nov so far',
    shown: ['25 Nov 2025', '25 Oct 2026'],
  },
  {
    width: 360,
    startDay: 1,
    named: 'in full where a short and a long name fit together',
    last: 'November 2026 so far',
    shown: ['Dec 2025', 'Nov 2026 so far'],
  },
])
  test(`on a ${width}px phone with large text and months from day ${startDay}, the months chart in History names its first and last month ${named}`, async ({
    page,
    bankData,
  }) => {
    await startMonthOn(page, startDay);
    await setTextSize(page, '150%');
    const {months} = await openStudioPayment(page, bankData, {
      accounts: [{transactionsFetchedThrough: '2026-11-18', transactions: studioPayments()}],
    });
    await page.setViewportSize({width, height: 800});
    await expect(months.getByRole('row').last()).toContainText(last);
    const labels = page
      .getByRole('img', {name: /per month, /})
      .locator('.recharts-xAxis-tick-labels text');
    await expect(labels).toHaveText(shown);
    const [first, final] = [await boxOf(labels.first()), await boxOf(labels.last())];
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.x + first.width).toBeLessThan(final.x);
    expect(final.x + final.width).toBeLessThanOrEqual(width);
  });

test('past midnight into a new month, a merchant’s months in History wait for the new month’s figures', async ({
  page,
  bankData,
}) => {
  const at = new Date('2026-11-30T23:59:30+01:00');
  const path = await studioPaymentPath(
    page,
    bankData,
    {
      accounts: [
        {
          transactionsFetchedThrough: '2026-12-01',
          transactions: [...studioPayments(), studioPayment('2026-12-01', '-45.00')],
        },
      ],
    },
    {at},
  );
  await page.clock.install({time: at});
  await page.setViewportSize({width: 1440, height: 900});
  const release = await holdRequests(page, MONTHS, {when: inNewMonth});
  await page.goto(path);
  const {history, months} = paymentDetails(page);
  await expect(months.getByRole('row')).toHaveCount(13);
  try {
    await skipClock(page, 60_000);
    await expect.poll(() => release.held.length).toBe(1);
    expect(new URL(release.held[0].url()).searchParams.get('from')).toBe('2026-01-01');
    await expect(history.getByRole('status', {name: 'Loading months'})).toBeVisible();
    await expect(months).toHaveCount(0);
  } finally {
    release();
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
    const path = await studioPaymentPath(
      page,
      bankData,
      {
        accounts: [
          {
            transactions: [
              ...studioPayments().slice(0, 2),
              studioPayment('2026-09-15', '-45.00', {category: 'NEEDS_REVIEW'}),
            ],
          },
        ],
      },
      {index: 2},
    );
    await page.clock.setFixedTime(TODAY);
    await page.goto(path);
    await paymentDetails(page).category.click();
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
