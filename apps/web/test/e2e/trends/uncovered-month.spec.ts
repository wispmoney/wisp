import type {Locator} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {payments} from '../../data/recurring-bank-data.data';
import {expect, merchantDetails, paymentDetails, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';
import {panelChart} from '../../utils/panel-chart';
import {openedPaymentPath} from '../../utils/payment-details';

const marketPayment = (bookingDate: string, amount: string): TestBankTransactionInput => ({
  amount,
  bookingDate,
  counterpartyName: 'Example Market',
  description: 'Example Market',
  category: 'GROCERIES',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

const monthCells = (scope: Locator, name: RegExp) =>
  scope.getByRole('row').filter({hasText: name}).locator('th, td');

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('a month no account covers says the data doesn’t cover it, and the merchant’s months mark it blank', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    syncedAt: '2026-09-30T12:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-06-30',
        transactions: [
          ...payments(
            'Example Landlord',
            'HOUSING_AND_UTILITIES',
            ['2026-06-01', '2026-05-01', '2026-04-01', '2026-03-01'].map((day) => [
              day,
              '-1150.00',
            ]),
          ),
          ...['2026-04-05', '2026-05-05', '2026-06-05'].map((day) => marketPayment(day, '-40.00')),
        ],
      },
      {
        transactionsFetchedThrough: '2026-09-30',
        transactions: ['2026-08-05', '2026-08-20', '2026-09-05', '2026-09-20'].map((day) =>
          marketPayment(day, '-30.00'),
        ),
      },
    ],
  });
  await page.clock.setFixedTime(new Date('2026-10-01T12:00:00.000Z'));

  await page.goto('/trends?period=2026-07-01');
  await expect(page.getByRole('region', {name: 'No data for July 2026'})).toContainText(
    "Your data doesn't cover these days.",
  );

  await page.goto(
    await openedPaymentPath(
      page,
      bankAccounts[0].transactionIds[0],
      bankAccounts[1].transactionIds[3],
      '2026-10-01',
    ),
  );
  const details = paymentDetails(page);
  await expect(monthCells(details.months, /^July 2026/)).toHaveText([
    'July 2026',
    '—',
    '0 payments',
  ]);
  await details.merchant.click();
  const merchant = merchantDetails(details.root);
  await expect(monthCells(merchant.overTime, /^Jul 2026/)).toHaveText(['Jul 2026', '—', '0']);
  const julyTick = panelChart(merchant.overTime).locator('.recharts-xAxis-tick-labels text', {
    hasText: 'Jul',
  });
  const chartBox = await boxOf(panelChart(merchant.overTime).locator('svg.recharts-surface'));
  const tickBox = await boxOf(julyTick);
  await page.mouse.move(tickBox.x + tickBox.width / 2, chartBox.y + chartBox.height / 2);
  await expect(merchant.readout).toHaveText('Jul 2026');
});
