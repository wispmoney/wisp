import type {Locator, Page} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {
  test as base,
  expect,
  paymentDetails,
  rowParts,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {openedPaymentPath} from '../../utils/payment-details';
import {rowTint} from '../../utils/row-state';
import {countAfterToasts} from '../../utils/toasts';
import {pickTransactionCategory} from '../../utils/transaction-category';

const MERCHANT = 'Example Subscription';
const NOW = new Date('2026-11-02T12:00:00+01:00');

const payment = (day: string, amount: string): TestBankTransactionInput => ({
  amount,
  bookingDate: day,
  description: MERCHANT,
  category: 'ENTERTAINMENT',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

const SERIES = [
  payment('2026-10-29', '-12.99'),
  payment('2026-09-29', '-11.49'),
  payment('2026-08-29', '-12.99'),
  payment('2026-07-29', '-10.99'),
  payment('2026-06-29', '-9.99'),
];

const test = base.extend<{fetchedThrough: string}>({
  fetchedThrough: ['2026-11-01', {option: true}],
});

let ids: {october: string; september: string; august: string; july: string};

test.beforeEach(async ({bankData, fetchedThrough}) => {
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    bankCountry: 'NL',
    accounts: [
      {
        name: 'Everyday',
        transactionsFetchedThrough: fetchedThrough,
        transactions: [...SERIES, payment('2026-08-15', '-54.00')],
      },
    ],
  });
  const [october, september, august, july] = bankAccounts[0].transactionIds;
  ids = {october, september, august, july};
});

const across = ({x, width}: {x: number; width: number}) => ({x, width});

async function openPayment(page: Page, id: string, asOf = '2026-11-02') {
  await page.goto(await openedPaymentPath(page, ids.october, id, asOf));
}

const paymentRows = (page: Page) =>
  paymentDetails(page).paymentsAround.getByRole('listitem').locator('> *');

async function seriesUrl(series: Locator) {
  const href = await series.getAttribute('href');
  expect(href).toMatch(/^\/upcoming\?series=[\da-f]{32}$/);
  return href!;
}

for (const width of [320, 390, 1440]) {
  test.describe(`transaction recurring context at ${width}px`, () => {
    test.use({
      viewport: {width, height: 844},
      hasTouch: width < 768,
      timezoneId: 'Europe/Amsterdam',
    });

    test('opens a series payment with its recurring payment and its bank details in one column', async ({
      page,
    }) => {
      await page.clock.install({time: NOW});
      const asOf: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname.endsWith(`/${ids.october}/recurring`))
          asOf.push(url.searchParams.get('asOf')!);
      });
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      await expect(details.series).toHaveText('Recurring paymentMonthlyNext expected 29 Nov 2026');
      await seriesUrl(details.series);
      expect(asOf).toEqual(['2026-11-02']);
      await expect(details.categoryStatus).toHaveText('Suggested by AI');
      const category = details.categoryRow;
      await animationsSettled(page.locator('body'));
      const before = await boxOf(category);
      const hint = category.locator('[data-text]').first();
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
      const bank = details.bankDetails;
      const ownTransferRow = details.ownTransferSetting;
      const [bankBox, chevron, field, transfer] = await Promise.all([
        boxOf(bank),
        boxOf(bank.locator('svg').first()),
        boxOf(category),
        boxOf(ownTransferRow),
      ]);
      expect({x: bankBox.x, width: bankBox.width}).toEqual({x: field.x, width: field.width});
      expect(bankBox.y).toBeCloseTo(transfer.y + transfer.height, 0);
      expect(chevron.x).toBeCloseTo(field.x, 0);
      await bank.click({position: {x: bankBox.width - 24, y: bankBox.height / 2}});
      await expect(bank).toHaveAttribute('aria-expanded', 'true');
      await expect(details.ownTransfer).not.toBeChecked();
      await expect(ownTransferRow).toHaveText('Own transfer');
    });

    test('lists the payments around a series payment in line with its details, which stay put as the bank details open', async ({
      page,
    }) => {
      await page.clock.install({time: NOW});
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      const category = details.categoryRow;
      const bank = details.bankDetails;
      await expect(details.series).toBeVisible();
      await animationsSettled(page.locator('body'));
      const before = await boxOf(category);
      await bank.click();
      await expect(bank).toHaveAttribute('aria-expanded', 'true');
      const fold = details.paymentsAround;
      const contentLeft = (await boxOf(category)).x;
      const rows = paymentRows(page);
      await expect(rows).toHaveText([
        '29 Oct 2026This payment · €1.50 more than before-€12.99',
        '29 Sep 2026€1.50 less than before-€11.49',
        '29 Aug 2026€2.00 more than before-€12.99',
      ]);
      for (const row of await rows.all()) expect((await boxOf(row)).height).toBe(60);
      for (const edge of [
        details.series.locator('> *').first(),
        ...(await rows.all()).map((row) => row.locator('> *').first()),
      ])
        expect(Math.abs((await boxOf(edge)).x - contentLeft)).toBeLessThanOrEqual(1);
      const current = rows.filter({hasText: 'This payment'});
      await expect(current).not.toHaveAttribute('href');
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(fold.getByRole('link')).toHaveCount(2);
      expect(layoutShifts(across(before), across(await boxOf(category)))).toEqual([]);
    });

    test('the open bank details of a series payment scroll to the last one', async ({page}) => {
      await page.clock.install({time: NOW});
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      const bank = details.bankDetails;
      await expect(details.series).toBeVisible();
      await bank.click();
      await expect(bank).toHaveAttribute('aria-expanded', 'true');
      const lastBankDetail = details.root
        .locator(`#${await bank.getAttribute('aria-controls')}`)
        .locator('dl > div')
        .last();
      const viewport = details.scroller;
      expect(await viewport.evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)).toBe(0);
      await viewport.hover();
      await page.mouse.wheel(0, 1600);
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await expect(lastBankDetail).toBeInViewport();
      await expectNoHorizontalOverflow(page);
    });

    test('a payment around this one opens at the top of the details, on a tall and on a short screen', async ({
      page,
    }) => {
      await page.clock.install({time: NOW});
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      const fold = details.paymentsAround;
      const rows = paymentRows(page);
      const viewport = details.scroller;
      await expect(rows.filter({hasText: 'This payment'})).toContainText('29 Oct 2026');
      await details.bankDetails.click();
      await expect(details.bankDetails).toHaveAttribute('aria-expanded', 'true');
      await viewport.hover();
      await page.mouse.wheel(0, 1600);
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await fold.getByRole('link', {name: /29 Sep 2026/}).click();
      await expect(page).toHaveURL(new RegExp(`payment=${ids.september}`));
      await expect(details.amount).toContainText('11.49');
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(details.amount).toBeInViewport();
      await expect(rows.filter({hasText: 'This payment'})).toContainText('29 Sep 2026');
      await viewport.hover();
      await page.mouse.wheel(0, 1600);
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await page.setViewportSize({width, height: 420});
      await fold.getByRole('link', {name: /29 Oct 2026/}).click();
      await expect(page).toHaveURL(new RegExp(`payment=${ids.october}`));
      await expect(details.amount).toContainText('12.99');
      expect(await viewport.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(details.amount).toBeInViewport();
    });

    test('a category correction that takes a payment out of its series reads its recurring details again and lists the merchant payments', async ({
      page,
    }) => {
      await page.clock.install({time: NOW});
      const asOf: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname.endsWith(`/${ids.october}/recurring`))
          asOf.push(url.searchParams.get('asOf')!);
      });
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      await expect(details.series).toBeVisible();
      expect(asOf).toEqual(['2026-11-02']);
      await page.clock.resume();
      await pickTransactionCategory(page, 'Refund');
      await details.root
        .getByRole('region', {name: `Move other ${MERCHANT} payments to Refund too?`})
        .getByRole('button', {name: 'Just this one'})
        .click();
      await expect(details.categoryStatus).toHaveText('Manual');
      await expect.poll(() => asOf.length).toBeGreaterThan(1);
      await expect(details.series).toHaveCount(0);
      await expect(paymentRows(page)).toHaveText([
        '29 Oct 2026This payment-€12.99',
        '29 Sep 2026-€11.49',
        '29 Aug 2026-€12.99',
      ]);
      await expect(details.history.getByRole('button', {name: 'All 6 payments'})).toBeVisible();
      await expect(details.merchant).toBeVisible();
    });

    test.describe('once the bank has fetched months past the last payment', () => {
      test.use({fetchedThrough: '2027-03-15'});

      test('shows an ended series with its last payments', async ({page}) => {
        await page.clock.install({time: new Date('2027-03-15T12:00:00+01:00')});
        await openPayment(page, ids.october, '2027-03-15');
        await expect(paymentDetails(page).series).toHaveText('Recurring paymentMonthlyEnded');
        const rows = paymentRows(page);
        await expect(rows).toHaveCount(3);
        await expect(rows.first()).toContainText('This payment');
        await expect(rows.nth(1)).toContainText('29 Sep 2026');
      });
    });

    test('retries unavailable recurring context while preserving payment details', async ({
      page,
    }) => {
      await page.clock.install({time: NOW});
      await rateLimited(page, `**/bank-transactions/${ids.october}/recurring?**`, {times: 1});
      await openPayment(page, ids.october);
      const details = paymentDetails(page);
      const alert = details.root.getByRole('alert');
      await expect(alert.getByRole('heading')).toHaveText("Couldn't load recurring details");
      await expect(alert).toContainText('Too many requests. Try again in about 30 seconds.');
      await expect(alert).toContainText(/429 · \d{2}:\d{2}/);
      expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
      await expect(details.amount).toContainText('12.99');
      await expect(details.category).toBeEnabled();
      await alert.getByRole('button', {name: 'Try again', exact: true}).click();
      await expect(details.series).toBeVisible();
    });
  });
}

test.describe('a series row on a pointer screen', () => {
  test.use({viewport: {width: 1440, height: 844}});

  test('tints a payment around this one on hover', async ({page}) => {
    await page.clock.install({time: NOW});
    await openPayment(page, ids.october);
    const older = paymentDetails(page).paymentsAround.getByRole('link', {name: /29 Sep 2026/});
    expect(await rowTint(older)).toBe('none');
    await older.hover();
    await expect.poll(() => rowTint(older)).toBe('hover');
  });
});

test.describe('the recurring fold on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('scrolls to the last bank detail by swiping', async ({page, browserName}) => {
    test.skip(browserName !== 'chromium', 'Chromium: touch is sent through CDP.');
    await page.clock.install({time: NOW});
    await openPayment(page, ids.october);
    const details = paymentDetails(page);
    await details.bankDetails.click();
    const lastBankDetail = details.root
      .locator(`#${await details.bankDetails.getAttribute('aria-controls')}`)
      .locator('dl > div')
      .last();
    const viewport = details.scroller;
    const box = await boxOf(viewport);
    const touch = await page.context().newCDPSession(page);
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
  });
});

test.describe('a series payment among one-off payments to the same payee', () => {
  test.use({viewport: {width: 390, height: 844}});

  test('leads to its merchant and its recurring payment, then lists the series payments around it, each said against the one before it, the last row too', async ({
    page,
  }) => {
    await page.clock.install({time: NOW});
    await openPayment(page, ids.july);
    const details = paymentDetails(page);
    await expect(details.merchant).toHaveText(
      'MerchantExample Subscription6 payments · €112.45 since Jun 2026',
    );
    await expect(details.series).toHaveText('Recurring paymentMonthlyNext expected 29 Nov 2026');
    const [setting, merchantRow, seriesRow, history] = await Promise.all([
      boxOf(details.ownTransferSetting),
      boxOf(details.merchant),
      boxOf(details.series),
      boxOf(details.heading('History')),
    ]);
    expect(merchantRow.y).toBeGreaterThanOrEqual(setting.y + setting.height);
    expect(seriesRow.y).toBeCloseTo(merchantRow.y + merchantRow.height, 0);
    expect(history.y).toBeGreaterThanOrEqual(seriesRow.y + seriesRow.height);
    expect(seriesRow.height).toBe(merchantRow.height);
    for (const link of [details.merchant, details.series]) {
      await expect(link.locator('img')).toHaveCount(0);
      await expect(link.locator('svg')).toHaveCount(2);
    }
    const series = await seriesUrl(details.series);
    await details.merchant.click();
    const merchant = details.root.getByRole('region', {name: 'Merchant', exact: true});
    await expect(merchant.getByRole('heading', {name: MERCHANT})).toBeVisible();
    await merchant.getByRole('button', {name: 'Back to transaction'}).click();
    await expect(merchant).toHaveCount(0);
    const payments = paymentRows(page);
    await expect(payments).toHaveText([
      '29 Aug 2026€2.00 more than before-€12.99',
      '29 Jul 2026This payment · €1.00 more than before-€10.99',
      '29 Jun 2026-€9.99',
    ]);
    const all = details.history.getByRole('link', {name: 'All 5 payments'});
    await expect(all).toHaveAttribute('href', series);
    await payments.filter({hasText: '29 Aug 2026'}).click();
    await expect(page).toHaveURL(new RegExp(`payment=${ids.august}`));
    await expect(payments).toHaveText([
      '29 Sep 2026€1.50 less than before-€11.49',
      '29 Aug 2026This payment · €2.00 more than before-€12.99',
      '29 Jul 2026€1.00 more than before-€10.99',
    ]);
  });
});

test('Enter on the recurring payment in a transaction’s details opens it on Upcoming', async ({
  page,
}) => {
  await page.clock.install({time: NOW});
  await page.goto('/transactions');
  await rowParts(transactionList(page).rows.first()).open.click();
  const {series} = transactionDetails(page);
  await expect(series).toHaveText('Recurring paymentMonthly · Next expected 29 Nov 2026');
  const address = await seriesUrl(series);
  await series.press('Enter');
  await expect(page).toHaveURL(address);
  await expect(page.getByRole('region', {name: 'Recurring payment details'})).toBeVisible();
});
