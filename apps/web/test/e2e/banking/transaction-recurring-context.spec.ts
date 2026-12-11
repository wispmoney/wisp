import type {Page, Route} from '@playwright/test';
import {BankTransaction, BankTransactionRecurring, MerchantGroup} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {datedPage} from '../../utils/nearby-route';
import {rowTint} from '../../utils/row-state';
import {countAfterToasts} from '../../utils/toasts';
import {pickTransactionCategory} from '../../utils/transaction-category';

const ID = '00000000-0000-4000-8000-000000000851';
const OLDER_ID = '00000000-0000-4000-8000-000000000852';
const transaction: BankTransaction = createBankTransaction({
  id: ID,
  displayDescription: 'Example Subscription',
  description: 'EXAMPLE SUBSCRIPTION PAYMENT REFERENCE 0042',
  counterpartyName: null,
  transactionDate: '2026-10-29',
  bookingDate: '2026-10-30',
  valueDate: '2026-10-30',
  amount: '-12.99',
  currency: 'EUR',
  creditDebitIndicator: 'DBIT',
  direction: 'EXPENSE',
  transactionType: 'CARD_PAYMENT',
  transactionStatus: 'BOOK',
  referenceNumber: 'EXAMPLE-0042',
  bankName: 'Example Bank',
  bankCountry: 'NL',
  bankAccountName: 'Everyday',
  category: 'ENTERTAINMENT',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  categoryConfidence: null,
  cashFlowTreatment: 'EXPENSE',
});
const series: BankTransactionRecurring = {
  key: 'a'.repeat(32),
  cadence: 'MONTHLY',
  status: 'ACTIVE',
  nextExpectedDate: '2026-11-29',
  payments: [
    {
      id: ID,
      transactionDate: '2026-10-29',
      bookingDate: '2026-10-30',
      amount: '-12.99',
      currency: 'EUR',
    },
    {
      id: OLDER_ID,
      transactionDate: '2026-09-29',
      bookingDate: '2026-09-30',
      amount: '-11.49',
      currency: 'EUR',
    },
    {
      id: '00000000-0000-4000-8000-000000000853',
      transactionDate: '2026-08-29',
      bookingDate: '2026-08-30',
      amount: '-12.99',
      currency: 'EUR',
    },
  ],
};

const seriesRows = series.payments.map((payment) =>
  createBankTransaction({
    ...transaction,
    ...payment,
    date: payment.transactionDate,
    valueDate: payment.bookingDate,
  }),
);

/** Answers a list read scoped to the series with its payments, and any other list read with `rows`. */
function listOf(route: Route, rows: BankTransaction[]) {
  if (route.request().isNavigationRequest()) return route.continue();
  const filter = new URL(route.request().url()).searchParams.get('filter[recurringSeriesKey]');
  const transactions = filter === series.key ? seriesRows : rows;
  return fulfillJson(route, {transactions, total: transactions.length});
}

async function mockDetails(page: Page) {
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000850',
      name: 'Example Owner',
      email: 'user@example.com',
    }),
  );
  await page.route('**/bank-transactions?**', (route) => listOf(route, [transaction]));
  await mockJson(page, `**/bank-transactions/${ID}`, transaction);
}

for (const width of [320, 390, 1440]) {
  test.describe(`transaction recurring context at ${width}px`, () => {
    test.use({
      storageState: {cookies: [], origins: []},
      viewport: {width, height: 844},
      hasTouch: width < 768,
      timezoneId: 'Europe/Amsterdam',
    });

    test('inspects recurring history and refreshes its membership after a category correction', async ({
      page,
      browserName,
    }) => {
      if (browserName === 'chromium' && width < 768) test.slow();
      await page.clock.install({time: new Date('2026-11-02T12:00:00+01:00')});
      await mockDetails(page);
      let saved = {...transaction};
      let recurring: typeof series | null = {...series};
      let reads = 0;
      await page.route('**/bank-transactions?**', (route) => listOf(route, [saved]));
      await page.route(`**/bank-transactions/${ID}`, (route) => fulfillJson(route, saved));
      await page.route(`**/bank-transactions/${ID}/recurring?**`, (route) => {
        expect(new URL(route.request().url()).searchParams.get('asOf')).toBe('2026-11-02');
        reads++;
        return fulfillJson(route, recurring);
      });
      await mockJson(page, `**/bank-transactions/${OLDER_ID}`, {
        ...transaction,
        id: OLDER_ID,
        date: '2026-09-29',
        transactionDate: '2026-09-29',
        bookingDate: '2026-09-30',
        amount: '-11.49',
      });
      await mockJson(page, `**/bank-transactions/${OLDER_ID}/recurring?**`, series);
      await mockJson(page, `**/bank-transactions/${ID}/category-impact?**`, {
        action: null,
        category: null,
        transactions: [],
        total: 0,
      });
      await page.route(`**/bank-transactions/${ID}/category`, (route) => {
        saved = {...saved, category: 'SHOPPING', categorySource: 'MANUAL'};
        recurring = null;
        return fulfillJson(route, saved);
      });
      await page.goto(`/transactions?transactionId=${ID}`);
      const inspector = page.getByTestId('bank-transaction-inspector');
      const seriesRow = inspector.getByTestId('recurring-series');
      await expect(seriesRow).toHaveText('Recurring paymentMonthlyNext expected 29 Nov 2026');
      await expect(seriesRow).toHaveAttribute('href', `/recurring?series=${series.key}`);
      const source = inspector.getByTestId('bank-transaction-category-status');
      await expect(source).toHaveText('Suggested by AI');
      const category = inspector.getByTestId('bank-transaction-category-control');
      // The rail slides in around the details, so wait for every animation on the page, not only those inside.
      await animationsSettled(page.locator('body'));
      const before = await boxOf(category);
      // The source sits inside the field, whole or in short and never cut, so the row is as tall as the next one.
      const hint = category.getByTestId('category-field-hint');
      // At 320px the category name takes all the room.
      await expect(hint).toHaveAttribute(
        'data-text',
        width > 320 ? /^(Suggested by AI|AI)$/ : /^(Suggested by AI|AI|)$/,
      );
      expect(
        await hint.evaluate(
          (element) => (element as HTMLElement).offsetWidth <= element.parentElement!.clientWidth,
        ),
      ).toBe(true);
      expect(before.height).toBe(
        (await boxOf(category.locator('xpath=following-sibling::div[1]'))).height,
      );
      const bank = inspector.getByRole('button', {name: 'Bank details', exact: true});
      const [bankBox, chevron, field, transfer] = await Promise.all([
        boxOf(bank),
        boxOf(bank.locator('svg').first()),
        boxOf(category),
        boxOf(inspector.getByTestId('own-transfer-setting')),
      ]);
      // The fold closes the properties: right under Own transfer, as wide as they are, its chevron on their left edge.
      expect({x: bankBox.x, width: bankBox.width}).toEqual({x: field.x, width: field.width});
      expect(bankBox.y).toBeCloseTo(transfer.y + transfer.height, 0);
      expect(chevron.x).toBeCloseTo(field.x, 0);
      await bank.click({position: {x: bankBox.width - 24, y: bankBox.height / 2}});
      await expect(bank).toHaveAttribute('aria-expanded', 'true');
      const ownTransfer = inspector.getByTestId('own-transfer-setting');
      await expect(ownTransfer.getByRole('switch', {name: 'Own transfer'})).not.toBeChecked();
      await expect(ownTransfer).toHaveText('Own transfer');
      const lastBankDetail = inspector.getByTestId('bank-details-fold').locator('dl > div').last();
      const fold = inspector.getByRole('list', {name: 'Payments around this one'});
      const contentLeft = (await boxOf(category)).x;
      const rows = fold.getByTestId('history-payment');
      // Newest first, each saying how far it moved from the one before it.
      await expect(rows).toHaveText([
        '29 Oct 2026This payment · €1.50 more than before-€12.99',
        '29 Sep 2026€1.50 less than before-€11.49',
        '29 Aug 2026-€12.99',
      ]);
      for (const row of await rows.all()) expect((await boxOf(row)).height).toBe(60);
      for (const edge of [
        seriesRow.locator('> *').first(),
        ...(await rows.all()).map((row) => row.locator('> *').first()),
      ])
        expect(Math.abs((await boxOf(edge)).x - contentLeft)).toBeLessThanOrEqual(1);
      const current = rows.filter({hasText: 'This payment'});
      await expect(current).not.toHaveAttribute('href');
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(fold.getByRole('link')).toHaveCount(2);
      const after = await boxOf(category);
      expect(after.x).toBe(before.x);
      expect(after.width).toBe(before.width);
      const viewport = inspector.locator('[data-radix-scroll-area-viewport]');
      expect(await viewport.evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)).toBe(0);
      await viewport.hover();
      await page.mouse.wheel(0, 1600);
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await expect(lastBankDetail).toBeInViewport();
      if (browserName === 'chromium' && width < 768) {
        await viewport.evaluate((el) => {
          el.scrollTop = 0;
        });
        const box = await boxOf(viewport);
        const touch = await page.context().newCDPSession(page);
        // Enough swipes to reach the end of the details under the drawer's handle.
        for (let swipe = 0; swipe < 4; swipe++) {
          const x = box.x + box.width / 2,
            y = box.y + box.height - 40;
          await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
          for (let step = 1; step <= 10; step++) {
            await touch.send('Input.dispatchTouchEvent', {
              type: 'touchMove',
              touchPoints: [{x, y: y - step * 24}],
            });
            await page.evaluate(() => new Promise(requestAnimationFrame));
          }
          await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        }
        await expect(lastBankDetail).toBeInViewport();
      }
      await expectNoHorizontalOverflow(page);
      const older = fold.getByRole('link', {name: /29 Sep 2026/});
      if (width >= 768) {
        expect(await rowTint(older)).toBe('none');
        await older.hover();
        await expect.poll(() => rowTint(older)).toBe('hover');
      }
      await older.click();
      await expect(page).toHaveURL(new RegExp(`transactionId=${OLDER_ID}`));
      const amount = inspector.getByTestId('bank-transaction-detail-amount');
      await expect(amount).toContainText('11.49');
      const bodyScroll = inspector
        .getByTestId('bank-transaction-inspector-body')
        .locator('[data-radix-scroll-area-viewport]');
      await expect.poll(() => bodyScroll.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(amount).toBeInViewport();
      await expect(rows.filter({hasText: 'This payment'})).toContainText('29 Sep 2026');
      await bodyScroll.hover();
      await page.mouse.wheel(0, 1600);
      await expect.poll(() => bodyScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      // In a short window the next payment is taller than the view even with its folds closed.
      await page.setViewportSize({width, height: 420});
      await fold.getByRole('link', {name: /29 Oct 2026/}).click();
      await expect(page).toHaveURL(new RegExp(`transactionId=${ID}`));
      await expect(amount).toContainText('12.99');
      expect(await bodyScroll.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(amount).toBeInViewport();
      await page.setViewportSize({width, height: 844});
      await page.goBack();
      await page.goBack();
      await page.clock.resume();
      await pickTransactionCategory(page, 'Shopping');
      await expect(source).toHaveText('Manual');
      await expect.poll(() => reads).toBeGreaterThan(1);
      await expect(seriesRow).toHaveCount(0);
      await expect(fold).toHaveCount(0);
      await expect(inspector.getByRole('heading', {name: 'History', exact: true})).toBeHidden();
    });

    test('shows an ended series with its last payments', async ({page}) => {
      await mockDetails(page);
      await mockJson(page, `**/bank-transactions/${ID}/recurring?**`, {...series, status: 'ENDED'});
      await page.goto(`/transactions?transactionId=${ID}`);
      await expect(page.getByTestId('recurring-series')).toHaveText(
        'Recurring paymentMonthlyEnded',
      );
      const rows = page
        .getByRole('list', {name: 'Payments around this one'})
        .getByTestId('history-payment');
      await expect(rows).toHaveCount(3);
      await expect(rows.first()).toContainText('This payment');
      await expect(rows.nth(1)).toContainText('29 Sep 2026');
    });

    test('retries unavailable recurring context while preserving payment details', async ({
      page,
    }) => {
      await mockDetails(page);
      let reads = 0;
      await page.route(`**/bank-transactions/${ID}/recurring?**`, (route) =>
        ++reads === 1
          ? fulfillJson(route, {retryAfterSeconds: 30}, 429)
          : fulfillJson(route, series),
      );
      await page.goto(`/transactions?transactionId=${ID}`);
      const inspector = page.getByTestId('bank-transaction-inspector');
      const alert = inspector.getByRole('alert');
      await expect(alert.getByRole('heading')).toHaveText("Couldn't load recurring details");
      await expect(alert).toContainText(
        'Too many requests for now. Try again in about 30 seconds.',
      );
      await expect(alert).toContainText(/429 · \d{2}:\d{2}/);
      expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
      await expect(inspector.getByTestId('bank-transaction-detail-amount')).toContainText('12.99');
      await expect(inspector.getByRole('combobox', {name: 'Transaction category'})).toBeEnabled();
      await alert.getByRole('button', {name: 'Try again', exact: true}).click();
      await expect(inspector.getByTestId('recurring-series')).toBeVisible();
    });
  });
}

test.describe('a series payment among one-off payments to the same payee', () => {
  test.use({storageState: {cookies: [], origins: []}, viewport: {width: 390, height: 844}});

  test('leads to its merchant and its recurring payment, then lists the series payments around it, each said against the one before it, the last row too', async ({
    page,
  }) => {
    const GROUP = 'b_00000000000000000000000000000851';
    const JULY_ID = '00000000-0000-4000-8000-000000000855';
    const payment = (id: string, date: string, amount: string) =>
      createBankTransaction({
        ...transaction,
        id,
        merchantGroupId: GROUP,
        date,
        transactionDate: date,
        amount,
      });
    const seriesPayments = [
      payment(ID, '2026-10-29', '-12.99'),
      payment(OLDER_ID, '2026-09-29', '-11.49'),
      payment('00000000-0000-4000-8000-000000000853', '2026-08-29', '-12.99'),
      payment(JULY_ID, '2026-07-29', '-10.99'),
      payment('00000000-0000-4000-8000-000000000856', '2026-06-29', '-9.99'),
    ];
    const oneOff = payment('00000000-0000-4000-8000-000000000854', '2026-08-15', '-54.00');
    await mockDetails(page);
    await page.route('**/bank-transactions?**', (route) => {
      if (route.request().isNavigationRequest()) return route.continue();
      const params = new URL(route.request().url()).searchParams;
      const inSeries = params.has('filter[recurringSeriesKey]');
      return fulfillJson(
        route,
        datedPage(inSeries ? seriesPayments : [...seriesPayments, oneOff], params),
      );
    });
    await mockJson(page, `**/bank-transactions/${JULY_ID}`, seriesPayments[3]);
    // The series answer holds only its newest payments, not the one opened here.
    await mockJson(page, `**/bank-transactions/${JULY_ID}/recurring?**`, series);
    await mockJson(page, `**/bank-transactions/${seriesPayments[2].id}`, seriesPayments[2]);
    await mockJson(page, `**/bank-transactions/${seriesPayments[2].id}/recurring?**`, series);
    await mockJson(page, `**/merchants/${GROUP}`, {
      id: GROUP,
      name: 'Example Subscription',
      kind: 'BRAND',
      logoUrl: null,
      spent: '112.45',
      received: '0.00',
      count: 6,
      firstDate: '2026-06-29',
      firstPaymentDate: '2026-06-29',
      lastPaymentDate: '2026-10-29',
      lastDate: '2026-10-29',
      baseCurrency: 'EUR',
      paid: '112.45',
      refunded: '0.00',
      paymentCount: 6,
      averagePayment: '18.74',
      excluded: {missingBaseAmount: 0},
      variants: [],
    } satisfies MerchantGroup);
    await mockJson(page, `**/merchants/${GROUP}/periods?**`, {
      baseCurrency: 'EUR',
      interval: 'month',
      periods: [],
    });
    await page.goto(`/transactions?transactionId=${JULY_ID}`);
    const inspector = page.getByTestId('bank-transaction-inspector');
    const links = inspector.getByTestId('transaction-links');
    await expect(links.locator('> *')).toHaveText([
      'MerchantExample Subscription6 payments · €112.45 since Jun 2026',
      'Recurring paymentMonthlyNext expected 29 Nov 2026',
    ]);
    const [setting, linksBox, history] = await Promise.all([
      boxOf(inspector.getByTestId('own-transfer-setting')),
      boxOf(links),
      boxOf(inspector.getByRole('heading', {name: 'History', exact: true})),
    ]);
    expect(linksBox.y).toBeGreaterThanOrEqual(setting.y + setting.height);
    expect(history.y).toBeGreaterThanOrEqual(linksBox.y + linksBox.height);
    const [merchantRow, seriesRow] = await Promise.all([
      boxOf(links.getByTestId('merchant-link')),
      boxOf(links.getByTestId('recurring-series')),
    ]);
    expect(seriesRow.height).toBe(merchantRow.height);
    await expect(links.getByTestId('merchant-logo-tile')).toHaveCount(0);
    await expect(links.getByTestId('nav-row-icon')).toHaveCount(2);
    await expect(links.getByTestId('recurring-series')).toHaveAttribute(
      'href',
      `/recurring?series=${series.key}`,
    );
    await links.getByTestId('merchant-link').click();
    const merchant = inspector.getByRole('region', {name: 'Merchant', exact: true});
    await expect(merchant.getByRole('heading', {name: 'Example Subscription'})).toBeVisible();
    await merchant.getByRole('button', {name: 'Back to transaction'}).click();
    await expect(merchant).toHaveCount(0);
    const payments = page
      .getByRole('list', {name: 'Payments around this one'})
      .getByTestId('history-payment');
    await expect(payments).toHaveText([
      '29 Aug 2026€2.00 more than before-€12.99',
      '29 Jul 2026This payment · €1.00 more than before-€10.99',
      '29 Jun 2026-€9.99',
    ]);
    const all = inspector.getByTestId('history-all-payments');
    await expect(all).toHaveText('All 5 payments');
    await expect(all).toHaveAttribute('href', `/recurring?series=${series.key}`);
    await payments.filter({hasText: '29 Aug 2026'}).click();
    await expect(payments).toHaveText([
      '29 Sep 2026€1.50 less than before-€11.49',
      '29 Aug 2026This payment · €2.00 more than before-€12.99',
      '29 Jul 2026€1.00 more than before-€10.99',
    ]);
  });
});
