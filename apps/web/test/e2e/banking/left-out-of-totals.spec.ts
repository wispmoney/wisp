import type {TestBankDataRequest} from '@wisp/contracts';

import {expect, test, transactionDetails, transactionList, transactionRow} from '../../fixtures';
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
  expect(await countAfterToasts(page, details.root.getByRole('alert'))).toBe(1);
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
