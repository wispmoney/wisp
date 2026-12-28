import type {Page} from '@playwright/test';
import type {
  BankTransactionLeftOutOfTotalsUpdate,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {animationsSettled, atLargeText, atUsualText, boxOf, layoutShifts} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const NOW = new Date('2026-11-02T12:00:00+01:00');
const BILL = 'Example Subscription';
const ONE_OFF = 'Example Bookshop';
const RECURRING = '**/bank-transactions/*/recurring?**';
const RHYTHM = 'Recurring paymentMonthly · Next expected 29 Nov 2026';
const FAILED = "Couldn't load recurring details.";

async function readRecurring(page: Page) {
  const answer = await page.request.get(`${API_URL}/recurring-series?asOf=2026-11-02`);
  expect(answer.status()).toBe(200);
}

async function listWithBill(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-01',
        transactions: [
          ...['2026-10-29', '2026-09-29', '2026-08-29', '2026-07-29', '2026-06-29'].map(
            (bookingDate) => ({
              amount: '-12.99',
              bookingDate,
              description: bookingDate === '2026-10-29' ? BILL : BILL.toUpperCase(),
            }),
          ),
          {amount: '-23.45', bookingDate: '2026-10-20', description: ONE_OFF},
        ],
      },
    ],
  });
  await readRecurring(page);
  await page.clock.setFixedTime(NOW);
  await page.goto('/transactions');
  await expect(transactionRow(page, ONE_OFF).root).toBeVisible();
}

const loadingRow = (page: Page) =>
  transactionDetails(page).root.getByRole('status', {name: 'Loading recurring payment'});

async function places(page: Page) {
  const {root, merchantHistory, bankDetails} = transactionDetails(page);
  await animationsSettled(root);
  return Promise.all([root, merchantHistory, bankDetails].map(boxOf));
}

for (const {at, viewport, atText} of [
  {at: '390px', viewport: {width: 390, height: 844}, atText: atUsualText},
  {at: '1000px', viewport: {width: 1000, height: 900}, atText: atUsualText},
  {at: '320px', viewport: {width: 320, height: 844}, atText: atUsualText},
  {at: '320px and 150% text', viewport: {width: 320, height: 1200}, atText: atLargeText},
])
  test.describe(`a recurring payment's details at ${at}`, () => {
    test.use({viewport});

    test('open at their final height, with the recurring row loading until its rhythm fills it and the focus left where it was', async ({
      page,
      bankData,
    }) => {
      await listWithBill(page, bankData);
      const details = transactionDetails(page);
      await atText(page, async () => {
        const release = await holdRequests(page, RECURRING);
        try {
          await transactionRow(page, BILL).open.click();
          await expect(loadingRow(page)).toHaveText('Recurring payment');
          await expect(details.series).toHaveCount(0);
          await expect(details.merchantHistory).toContainText('5 transactions');
          const loading = await places(page);
          const focused = await page.evaluateHandle(() => document.activeElement);
          release();
          await expect(details.series).toHaveText(RHYTHM);
          await expect(loadingRow(page)).toHaveCount(0);
          expect(layoutShifts(loading, await places(page))).toEqual([]);
          expect(await focused.evaluate((element) => element === document.activeElement)).toBe(
            true,
          );
        } finally {
          release();
        }
      });
    });

    test("say when the recurring details couldn't be loaded, and Try again fills the row in the same place", async ({
      page,
      bankData,
    }) => {
      await listWithBill(page, bankData);
      const details = transactionDetails(page);
      await atText(page, async () => {
        await rateLimited(page, RECURRING, {times: 1});
        await transactionRow(page, BILL).open.click();
        await expect(details.root.getByRole('alert')).toHaveText(FAILED);
        await expect(details.merchantHistory).toContainText('5 transactions');
        const failed = await places(page);
        const release = await holdRequests(page, RECURRING);
        try {
          await details.button('Try again').click();
          await expect(details.button('Trying again…')).toBeVisible();
          expect(layoutShifts(failed, await places(page))).toEqual([]);
        } finally {
          release();
        }
        await expect(details.series).toHaveText(RHYTHM);
        await expect(details.series).toBeFocused();
        await expect(details.root.getByRole('alert')).toHaveCount(0);
        expect(layoutShifts(failed, await places(page))).toEqual([]);
      });
    });
  });

test('a transaction without a recurring payment keeps no room for one, whether the answer is awaited, empty or refused', async ({
  page,
  bankData,
}) => {
  await listWithBill(page, bankData);
  const details = transactionDetails(page);
  const release = await holdRequests(page, RECURRING, {times: 1});
  try {
    await transactionRow(page, ONE_OFF).open.click();
    await expect(details.merchantHistory).toContainText('1 transaction');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(details.root.getByText('Recurring payment')).toHaveCount(0);
    const awaited = await places(page);
    const answered = page.waitForResponse(RECURRING);
    release();
    await answered;
    await expect(details.root.getByText('Recurring payment')).toHaveCount(0);
    expect(layoutShifts(awaited, await places(page))).toEqual([]);
  } finally {
    release();
  }
  await rateLimited(page, RECURRING);
  await page.reload();
  await expect(details.merchantHistory).toContainText('1 transaction');
  await expect(details.root.getByText(/recurring/i)).toHaveCount(0);
});

test('a recurring payment left out of the totals loses its row, and put back on another device it has the row again before the answer arrives', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await listWithBill(page, bankData);
  const details = transactionDetails(page);
  await transactionRow(page, BILL).open.click();
  await expect(details.series).toHaveText(RHYTHM);
  const counted = await places(page);
  const saved = page.waitForResponse('**/bank-transactions/*/left-out-of-totals');
  const emptied = page.waitForResponse(RECURRING);
  await details.inTotals.click();
  await details.totalsChoice('Left out').click();
  await expect(details.inTotals).toHaveText('In totalsLeft out');
  await emptied;
  await expect(details.root.getByText('Recurring payment')).toHaveCount(0);

  const putBack = await page.request.patch((await saved).url(), {
    data: {leftOutOfTotals: false} satisfies BankTransactionLeftOutOfTotalsUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(putBack.status()).toBe(200);
  await readRecurring(page);
  const release = await holdRequests(page, RECURRING);
  try {
    await page.clock.setFixedTime(new Date(NOW.getTime() + 60_000));
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect(details.inTotals).toHaveText('In totalsSpending');
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(details.root.getByText('Recurring payment')).toBeVisible();
    expect(layoutShifts(counted, await places(page))).toEqual([]);
  } finally {
    release();
  }
  await expect(details.series).toHaveText(RHYTHM);
});

test('offline, a listed recurring payment names what is missing in its row, and fills it once back online', async ({
  page,
  context,
  bankData,
}) => {
  await listWithBill(page, bankData);
  const details = transactionDetails(page);
  await context.setOffline(true);
  await transactionRow(page, BILL).open.click();
  await expect(details.root.getByRole('alert')).toContainText(FAILED);
  await expect(loadingRow(page)).toHaveCount(0);
  await context.setOffline(false);
  await expect(details.series).toHaveText(RHYTHM);
});
