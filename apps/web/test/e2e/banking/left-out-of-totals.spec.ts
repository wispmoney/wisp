import type {TestBankDataRequest} from '@wisp/contracts';

import {expect, test, transactionDetails, transactionList, transactionRow} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {
  allOf,
  animationsSettled,
  boxOf,
  layoutShifts,
  visibleText,
  watchPlaces,
} from '../../utils/layout';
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
          instructedAmount: '5.00',
          instructedCurrency: 'USD',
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
  await setInTotals(page, 'Left out');
  await expect(details.inTotals).toContainText('Left out');
  await expect(cafe.leftOut).toHaveText('Left out');
  await expect(cafe.amounts).toHaveText(['-€4.50', '-$5.00']);
  for (const amount of await allOf(cafe.amounts))
    await expect(amount).toHaveCSS('text-decoration-line', 'line-through');
  await details.close.click();
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €35.40');
});

test('a refused In totals change says so once on its choice, which stays in place, and pressing it again saves it without waiting for the list', async ({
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
  const place = await boxOf(details.totalsChoice('Left out'));
  const places = await watchPlaces(details.root, details.totalsChoices);
  await details.totalsChoice('Left out').click();
  await expect(details.root.getByRole('alert')).toHaveText(
    "Couldn't save how this transaction counts.",
  );
  expect(await countAfterToasts(page, details.root.getByRole('alert'))).toBe(1);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  const retry = details.button(/^Left out.*Couldn't save\s· Try again$/);
  expect(layoutShifts(place, await boxOf(retry))).toEqual([]);
  expect(await places()).toHaveLength(1);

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

test('a change in In totals whose reply was lost shows as stored once Wisp has read the transaction again', async ({
  page,
  bankData,
}) => {
  await bankData(fourPayments());
  await page.goto('/transactions');
  await transactionRow(page, 'Example Cafe').open.click();
  const details = transactionDetails(page);
  await expect(details.inTotals).toContainText('Spending');
  const lost = await holdRequests(page, '**/left-out-of-totals', {
    serverFirst: true,
    then: (route) => route.abort(),
  });
  lost();
  await details.inTotals.click();
  await details.totalsChoice('Left out').click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.inTotals).toContainText('Left out');
  await expect(transactionRow(page, 'Example Cafe').leftOut).toHaveText('Left out');
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
});

test('while offline, In totals says a connection is needed to save, and pressing a choice sends nothing', async ({
  page,
  context,
  bankData,
}) => {
  await bankData(fourPayments());
  await page.goto('/transactions');
  await transactionRow(page, 'Example Cafe').open.click();
  const details = transactionDetails(page);
  await expect(details.inTotals).toContainText('Spending');
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') writes.push(request.url());
  });
  await details.inTotals.click();
  await context.setOffline(true);
  await expect(details.root.getByRole('status')).toHaveText('Offline · Connect to save');
  const leftOut = details.totalsChoice('Left out');
  await expect(leftOut).toHaveAttribute('aria-disabled', 'true');
  await leftOut.dispatchEvent('click');
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await expect(details.step).toHaveText('In totals');
  await expect(details.totalsChoice('Spending')).toHaveAttribute('aria-pressed', 'true');
  expect(writes).toEqual([]);

  await context.setOffline(false);
  await expect(leftOut).not.toHaveAttribute('aria-disabled');
  await leftOut.click();
  await expect(details.inTotals).toContainText('Left out');
  expect(writes).toHaveLength(1);
});
