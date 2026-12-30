import type {Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {fetchedThrough, payments} from '../../data/recurring-bank-data.data';
import {expect, merchantDetails, test, transactionDetails, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  isInScroller,
  layoutShifts,
  scrollUnderFinger,
} from '../../utils/layout';
import {
  chooseCategory,
  openBankDetails,
  saveNote,
  setInTotals,
} from '../../utils/transaction-details';
import {detail, openSeries, openedPaymentPath, row} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const MERCHANT = 'Example Subscription';
const TODAY = '2026-11-02';
const PAID: [string, string][] = [
  ['2026-10-29', '-12.99'],
  ['2026-09-29', '-11.49'],
  ['2026-08-29', '-12.99'],
  ['2026-07-29', '-10.99'],
  ['2026-06-29', '-9.99'],
];
const paid = (dated = PAID, fields: Partial<TestBankTransactionInput> = {}) =>
  payments(MERCHANT, 'ENTERTAINMENT', dated, fields);

const listed = (page: Page) =>
  detail(page)
    .getByRole('list', {name: `Payments to ${MERCHANT}`})
    .getByRole('listitem');

const isPaymentList = ({searchParams}: URL) =>
  searchParams.has('filter[recurringSeriesKey]') &&
  ![...searchParams.keys()].some((key) => key.startsWith('filter[date]'));

const listOf = (page: Page, count: number) =>
  page.waitForResponse(
    async (response) =>
      isPaymentList(new URL(response.url())) &&
      response.request().method() === 'GET' &&
      ((await response.json()) as BankTransactionsResponse).total === count,
  );

async function openRecurring(page: Page, bankData: BankData, transactions = paid()) {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, transactions));
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
  await page.goto('/upcoming');
  await openSeries(page, MERCHANT);
  await expect(listed(page).first()).toBeVisible();
  return bankAccounts[0].transactionIds;
}

async function openByLink(
  page: Page,
  bankData: BankData,
  {
    transactions = paid(),
    index = 0,
  }: {transactions?: TestBankTransactionInput[]; index?: number} = {},
) {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, transactions));
  const ids = bankAccounts[0].transactionIds;
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
  await page.goto(await openedPaymentPath(page, ids[0], ids[index], TODAY));
  const details = transactionDetails(page);
  await expect(details.series).toBeVisible();
  return {ids, details};
}

for (const {width, layer} of [
  {width: 390, layer: 'sheet'},
  {width: 1280, layer: 'panel'},
])
  test(`at ${width}px a payment opens in the ${layer} of its recurring payment, where its changes can be made and undone, and Back shows them in the list`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await openRecurring(page, bankData);
    const layers = page.locator('[data-layer]');
    await animationsSettled(detail(page));
    await layers.evaluate((element) => element.setAttribute('data-first', ''));
    const second = listed(page).nth(1);
    await second.getByRole('link').click();
    const details = transactionDetails(page);
    await expect(details.step).toHaveText('Transaction');
    await expect(details.step).toBeFocused();
    await expect(details.amount).toHaveText('-€11.49');

    await chooseCategory(page, 'Travel');
    await details.update.click();
    await expect(details.category).toContainText('Travel');
    await details.undo.click();
    await expect(details.category).toContainText('Entertainment');
    await saveNote(page, 'Family plan');
    const listedWithout = listOf(page, PAID.length - 1);
    await setInTotals(page, 'Left out');
    await listedWithout;
    const release = await holdRequests(page, isPaymentList);
    try {
      await setInTotals(page, 'Spending');
      await expect(layers).toHaveCount(1);
      await expect(layers).toHaveAttribute('data-first', '');

      await details.back.click();
      await expect(detail(page)).toBeVisible();
      await expect(layers).toHaveAttribute('data-first', '');
      await expect(listed(page)).toHaveCount(PAID.length - 1);
    } finally {
      release();
    }
    await expect(listed(page)).toHaveCount(PAID.length);
    await expect(second.getByRole('link')).toBeFocused();
    await expect(second.getByRole('link')).toHaveAccessibleName(/note/i);
  });

for (const {late, steps, isLate} of [
  {late: 'the list', steps: ['Transaction'], isLate: isPaymentList},
  {
    late: 'the save',
    steps: ['In totals', 'Transaction'],
    isLate: ({pathname}: URL) => pathname.endsWith('/left-out-of-totals'),
  },
])
  test(`Back from a payment just left out of totals leads to its row while ${late} is on its way, and to the next one once it has left the list`, async ({
    page,
    bankData,
  }) => {
    await openRecurring(page, bankData);
    await listed(page).nth(1).getByRole('link').click();
    const details = transactionDetails(page);
    await expect(details.amount).toHaveText('-€11.49');
    const release = await holdRequests(page, isLate);
    try {
      await details.inTotals.click();
      await details.totalsChoice('Left out').click();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      for (const step of steps) {
        await expect(details.step).toHaveText(step);
        await details.back.click();
      }
      await expect(listed(page)).toHaveCount(PAID.length);
      await expect(listed(page).filter({hasText: '€11.49'}).getByRole('link')).toBeFocused();
    } finally {
      release();
    }
    await expect(listed(page)).toHaveCount(PAID.length - 1);
    const next = listed(page).nth(1);
    await expect(next).toContainText('29 Aug');
    await expect(next.getByRole('link')).toBeFocused();
  });

for (const width of [320, 1000])
  test(`at ${width}px and 150% text, Undo stands beside Close while Back leads to the recurring payment, with the title on one line and nothing moved`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 700});
    await page.addInitScript(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('html { font-size: 150% !important; }');
      document.adoptedStyleSheets.push(sheet);
    });
    const {details} = await openByLink(page, bankData);
    await chooseCategory(page, 'Travel');
    const header = details.root.locator('header').first();
    await animationsSettled(details.root);
    const before = await boxOf(header);
    await details.update.click();
    await expect(details.undo).toBeVisible();
    await animationsSettled(details.root);
    expect(layoutShifts(before, await boxOf(header))).toEqual([]);
    const [back, title, undo, close] = await Promise.all(
      [details.back, details.step, details.undo, details.close].map(boxOf),
    );
    expect(back.x + back.width).toBeLessThanOrEqual(title.x);
    expect(title.x + title.width).toBeLessThanOrEqual(undo.x);
    expect(undo.x + undo.width).toBeLessThanOrEqual(close.x);
    expect(close.x + close.width).toBeLessThanOrEqual(width);
    const lines = await details.step.evaluate((title) => {
      const words = document.createRange();
      words.selectNodeContents(title);
      return new Set([...words.getClientRects()].map(({top}) => top)).size;
    });
    expect(lines).toBe(1);
    await expectNoHorizontalOverflow(page);
  });

for (const width of [390, 1280])
  test(`at ${width}px a payment around the opened one opens from the top as the next step, and Back leads one step at a time to the recurring payment and then out of it`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 500});
    const ids = await openRecurring(page, bankData);
    await listed(page).first().getByRole('link').click();
    const details = transactionDetails(page);
    await expect(details.aroundRows).toHaveText([
      /^29 Oct.*This one\s· €1\.50 more than before-€12\.99$/,
      /^29 Sep.*€1\.50 less than before-€11\.49$/,
      /^29 Aug.*€2\.00 more than before-€12\.99$/,
    ]);
    await expect(details.aroundRows.first()).toHaveAttribute('aria-current', 'true');
    await details.aroundRows.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`[?&]series=[0-9a-f]{32}&open=transaction.${ids[1]}`));
    await expect(details.amount).toHaveText('-€11.49');
    await expect(details.step).toBeFocused();
    expect(await isInScroller(details.title)).toBe(true);

    await details.back.click();
    await expect(details.amount).toHaveText('-€12.99');
    await expect(details.aroundRows.nth(1)).toBeFocused();
    await details.back.click();
    await expect(detail(page)).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]open=/);
    await page.keyboard.press('Escape');
    await expect(detail(page)).toBeHidden();
    await expect(row(page, MERCHANT).first().getByRole('button').first()).toBeFocused();
  });

test('the merchant of an opened payment and its table open as steps that Back and Escape leave one at a time, and another of its payments is a step above it', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {ids, details} = await openByLink(page, bankData);
  await details.merchant.click();
  await expect(details.step).toHaveText('Merchant');
  const {openTable, table, rows} = merchantDetails(details.root);
  for (const leave of [() => details.back.click(), () => page.keyboard.press('Escape')]) {
    await openTable.click();
    await expect(table).toBeVisible();
    await leave();
    await expect(table).toHaveCount(0);
    await expect(openTable).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(details.merchant).toBeFocused();
  await details.merchant.click();
  await rows.filter({hasText: 'This one'}).click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.merchant).toBeFocused();
  await details.merchant.click();
  await details.back.click();
  await expect(details.merchant).toBeFocused();
  await details.merchant.click();
  await details.root.getByRole('link', {name: /11\.49/}).click();
  await expect(page).toHaveURL(new RegExp(`open=transaction\\.${ids[1]}`));
  await expect(details.step).toHaveText('Transaction');
  await expect(details.step).toBeFocused();
  await expect(details.amount).toHaveText('-€11.49');
  for (const step of ['Merchant', 'Transaction']) {
    await page.keyboard.press('Escape');
    await expect(details.step).toHaveText(step);
  }
  await page.keyboard.press('Escape');
  await expect(detail(page)).toBeVisible();
});

test('the recurring payment’s row in an opened payment goes back to it, and Back then leaves it', async ({
  page,
  bankData,
}) => {
  await openRecurring(page, bankData);
  await listed(page).first().getByRole('link').click();
  await transactionDetails(page).series.click();
  await expect(detail(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]open=/);
  await page.goBack();
  await expect(detail(page)).toBeHidden();
  await expect(page).toHaveURL(/\/upcoming$/);
});

test('a correction that ends a recurring payment keeps its payment open with Undo, and Back leaves to Upcoming', async ({
  page,
  bankData,
}) => {
  const {details} = await openByLink(page, bankData, {transactions: paid(PAID.slice(0, 3))});
  await chooseCategory(page, 'Refund');
  await details.update.click();
  await expect(details.series).toHaveCount(0);
  await expect(details.category).toContainText('Refund');
  await expect(details.undo).toBeVisible();
  await expect(details.aroundRows).toHaveCount(3);
  await expect(details.aroundRows.first()).not.toContainText('than before');
  await details.back.click();
  await expect(details.root).toBeHidden();
  await expect(page).toHaveURL(/\/upcoming$/);
});

for (const {width, source} of [
  {width: 320, source: 'AI'},
  {width: 390, source: 'AI'},
  {width: 390, source: 'MANUAL'},
] as const)
  test(`at ${width}px an opened payment with a category from ${source} says it is loading in the shape its details take`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1200});
    const {ids, details} = await openByLink(page, bankData, {
      transactions: paid(PAID, {categorySource: source}),
    });
    const release = await holdRequests(
      page,
      (url) => url.pathname.endsWith('/bank-transactions') || url.pathname.endsWith(ids[0]),
    );
    const loading = details.root.getByRole('status', {name: 'Loading transaction'});
    try {
      await page.reload();
      await expect(loading).toBeVisible();
      await animationsSettled(details.root);
      const before = await Promise.all(
        [details.root, details.back, details.close, details.around].map(boxOf),
      );
      release();
      await expect(details.amount).toHaveText('-€12.99');
      await expect(details.aroundRows).toHaveCount(3);
      const after = await Promise.all(
        [details.root, details.back, details.close, details.around].map(boxOf),
      );
      expect(layoutShifts(before, after)).toEqual([]);
    } finally {
      release();
    }
  });

test('a payment that no longer exists says so, and Back leads to its recurring payment', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await openByLink(page, bankData);
  const gone = `${ids[0].slice(0, -4)}ffff`;
  await page.goto(await openedPaymentPath(page, ids[0], gone, TODAY));
  await expect(details.heading("Couldn't find this transaction")).toBeVisible();
  await expect(details.button('Try again')).toHaveCount(0);
  await details.back.click();
  await expect(detail(page)).toContainText(MERCHANT);
});

test('an opened payment shows the same details as in Transactions', async ({page, bankData}) => {
  await page.setViewportSize({width: 1280, height: 900});
  const {ids, details} = await openByLink(page, bankData, {
    transactions: paid(PAID, {note: 'Family plan', tags: [{name: 'Home', color: 'orange'}]}),
  });
  const shown = async () => {
    await expect(details.aroundRows).toHaveCount(3);
    await expect(details.merchant).toContainText('5 transactions');
    const bank = await openBankDetails(page);
    const {title, facts, amount, category, tags, note, inTotals, series, merchant, around} =
      details;
    const parts = [title, facts, amount, category, tags, note, inTotals, series, merchant, around];
    return Promise.all([...parts, bank].map((part) => part.innerText()));
  };
  const here = await shown();
  await page.goto(`/transactions?transactionId=${ids[0]}`);
  await expect(transactionList(page).rows.first()).toBeVisible();
  expect(await shown()).toEqual(here);
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('a finger scrolls an opened payment past its last bank detail with the sheet still open', async ({
    page,
    bankData,
    browserName,
  }) => {
    const {details} = await openByLink(page, bankData);
    const last = (await openBankDetails(page)).getByRole('definition').last();
    await animationsSettled(details.root);
    expect(await isInScroller(last)).toBe(false);
    const area = {x: 0, y: 200, width: 390, height: 600};
    await expect(async () => {
      await scrollUnderFinger(page, area, browserName);
      await expect(details.aroundRows.last()).toBeInViewport({timeout: 100});
    }).toPass({timeout: 8000, intervals: [100]});
    await expect(details.step).toHaveText('Transaction');
    await expect(details.close).toBeInViewport();
  });
});
