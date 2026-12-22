import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {
  expect,
  selectionDock,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts, visibleText} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {setInTotals} from '../../utils/transaction-details';

const payee = (name: string) => ({description: name, counterpartyName: name});

const fourPayments = ({leftOut = []}: {leftOut?: string[]} = {}): TestBankDataRequest => ({
  accounts: [
    {
      transactions: [
        {
          amount: '-4.50',
          bookingDate: '2026-09-20',
          ...payee('Example Cafe'),
          category: 'EATING_OUT',
          leftOutOfTotals: leftOut.includes('Example Cafe'),
        },
        {
          amount: '-12.00',
          bookingDate: '2026-09-18',
          ...payee('Example Bookshop'),
          leftOutOfTotals: leftOut.includes('Example Bookshop'),
        },
        {
          amount: '-23.40',
          bookingDate: '2026-09-15',
          ...payee('Example Market'),
          category: 'GROCERIES',
          leftOutOfTotals: leftOut.includes('Example Market'),
        },
        {
          amount: '1500.00',
          bookingDate: '2026-09-01',
          ...payee('Example Employer'),
          category: 'INCOME',
        },
      ],
    },
  ],
});

test('leaves a row out from its details, marks it and drops the totals', async ({
  page,
  bankData,
}) => {
  await bankData(fourPayments());
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  const cafe = transactionRow(page, 'Example Cafe');
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €39.90');
  await expect.poll(() => visibleText(list.totals)).toContain('Income €1,500.00');
  await expect(list.rows.filter({has: page.getByText('Left out', {exact: true})})).toHaveCount(0);

  await cafe.open.click();
  const details = transactionDetails(page);
  await expect(details.inTotals).toContainText('Spending');
  await setInTotals(page, 'Leave out of totals');
  await expect(details.inTotals).toContainText('Left out');
  await expect(cafe.leftOut).toHaveText('Left out');
  await expect(cafe.amount).toHaveCSS('text-decoration-line', 'line-through');
  await details.close.click();
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €35.40');
});

test('a refused In totals change says so once on its button, which stays in place, and Try again saves it without waiting for the list', async ({
  page,
  bankData,
}) => {
  await bankData(fourPayments());
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  const cafe = transactionRow(page, 'Example Cafe');
  await cafe.open.click();
  const details = transactionDetails(page);
  await errorReply(page, '**/left-out-of-totals', {
    body: {statusCode: 500, message: 'Internal server error'},
    times: 1,
  });
  await details.inTotals.click();
  await animationsSettled(details.root);
  const place = await boxOf(details.button('Leave out of totals'));
  await details.button('Leave out of totals').click();
  await expect(details.root.getByRole('alert')).toHaveText(
    "Couldn't save whether it counts in totals.",
  );
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  const retry = details.button("Couldn't save · Try again");
  expect(layoutShifts(place, await boxOf(retry))).toEqual([]);

  const release = await holdRequests(page, /\/bank-transactions\?/);
  try {
    await retry.click();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(details.step).toHaveText('Transaction');
    await expect(details.inTotals).toContainText('Left out');
    await details.close.click();
    await expect(cafe.leftOut).toHaveText('Left out');
  } finally {
    release();
  }
});

test('leaves two rows out from the bulk bar', async ({page, bankData}) => {
  await bankData(fourPayments({leftOut: ['Example Cafe']}));
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  const cafe = transactionRow(page, 'Example Cafe');
  const bookshop = transactionRow(page, 'Example Bookshop');
  const market = transactionRow(page, 'Example Market');
  await expect(cafe.leftOut).toHaveText('Left out');
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €35.40');

  await bookshop.select.click();
  await market.select.click();
  const dock = selectionDock(page);
  await expect(dock.summary).toContainText('2 selected');
  await dock.root.getByRole('button', {name: 'Leave out'}).click();
  await expect(page.getByText('2 left out of totals')).toBeVisible();
  await expect(dock.root).toBeHidden();
  await expect(bookshop.leftOut).toBeVisible();
  await expect(market.leftOut).toBeVisible();
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €0.00');
  await expect.poll(() => visibleText(list.totals)).toContain('Income €1,500.00');
});

test('counts left-out rows in totals again from the bulk bar', async ({page, bankData}) => {
  const names = ['Example Cafe', 'Example Bookshop', 'Example Market'];
  await bankData(fourPayments({leftOut: names}));
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  const list = transactionList(page);
  const rows = names.map((name) => transactionRow(page, name));
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €0.00');
  for (const row of rows) await expect(row.leftOut).toBeVisible();
  for (const row of rows) await row.select.click();
  const dock = selectionDock(page);
  await dock.root.getByRole('button', {name: 'Count in totals'}).click();
  await expect(page.getByText('3 counted in totals again')).toBeVisible();
  for (const row of rows) await expect(row.leftOut).toHaveCount(0);
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €39.90');
});

const BOOKSHOP_COUNT = 55;

test.describe('every row the filters match, from the bulk bar', () => {
  test.use({viewport: {width: 1440, height: 900}});

  const selectAllBookshopRows = async (
    page: Page,
    bankData: (data: TestBankDataRequest) => Promise<unknown>,
    leftOutOfTotals: boolean,
  ) => {
    await bankData({
      accounts: [
        {
          transactions: [
            {amount: '-4.50', bookingDate: '2026-09-20', ...payee('Example Cafe')},
            ...Array.from({length: BOOKSHOP_COUNT}, (_, index) => ({
              amount: '-12.00',
              bookingDate: new Date(Date.UTC(2026, 7, 31 - index)).toISOString().slice(0, 10),
              ...payee('Example Bookshop'),
              category: 'SHOPPING' as const,
              ...(leftOutOfTotals && {leftOutOfTotals}),
            })),
          ],
        },
      ],
    });
    await page.goto('/transactions?search=Example%20Bookshop');
    const list = transactionList(page);
    const dock = selectionDock(page);
    await expect(list.rows).toHaveCount(50);
    await list.rows.first().getByRole('checkbox').click();
    await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
    await dock.root.getByRole('button', {name: `Select all ${BOOKSHOP_COUNT}`}).click();
    await expect(dock.summary).toHaveText(`All ${BOOKSHOP_COUNT} selected`);
    return {dock, leftOut: list.rows.filter({has: page.getByText('Left out', {exact: true})})};
  };

  test('leaves them all out of totals', async ({page, bankData}) => {
    const {dock, leftOut} = await selectAllBookshopRows(page, bankData, false);
    await expect(leftOut).toHaveCount(0);
    await dock.root.getByRole('button', {name: 'Leave out'}).click();
    await expect(page.getByText(`${BOOKSHOP_COUNT} left out of totals`)).toBeVisible();
    await expect(dock.root).toBeHidden();
    await expect(leftOut).toHaveCount(50);
  });

  test('offers to count them all again once they are all left out', async ({page, bankData}) => {
    const {dock, leftOut} = await selectAllBookshopRows(page, bankData, true);
    await expect(leftOut).toHaveCount(50);
    await dock.root.getByRole('button', {name: 'Count in totals'}).click();
    await expect(page.getByText(`${BOOKSHOP_COUNT} counted in totals again`)).toBeVisible();
    await expect(leftOut).toHaveCount(0);
  });
});
