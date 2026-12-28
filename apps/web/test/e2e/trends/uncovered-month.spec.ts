import type {Locator} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {HOME_NOW, cashFlowRows, startingOn} from '../../data/home-bank-data.data';
import {payments} from '../../data/recurring-bank-data.data';
import {expect, merchantDetails, paymentDetails, test} from '../../fixtures';
import {staggerHome} from '../../utils/api-mocks';
import {expectLoaded, setTextSize} from '../../utils/layout';
import {openedPaymentPath} from '../../utils/payment-details';
import {movedPlaces, placedOn, recordPlaces} from '../../utils/placed';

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

test('a month no account covers says its days are missing, and the merchant’s months mark it blank', async ({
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
  await expect(page.getByRole('region', {name: 'Spent in July 2026'})).toContainText(
    'These days are missingYour bank or files gave Wisp no data for them.',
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
  await merchant.chart.press('End');
  for (let month = 0; month < 3; month++) await merchant.chart.press('ArrowLeft');
  await expect(merchant.reading).toHaveText(/^July 2026\s*No data$/);
  await expect(merchant.total).toHaveText('—');
  await merchant.openTable.click();
  await expect(monthCells(merchant.root, /^July 2026/)).toHaveText(['July 2026', 'No data']);
});

function withoutAugust() {
  const rows = cashFlowRows({through: '2026-10-28'});
  return {
    syncedAt: '2026-10-28T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-07-31',
        transactions: rows.filter(({bookingDate}) => bookingDate! < '2026-08-01'),
      },
      {transactionsFetchedThrough: '2026-10-28', transactions: startingOn('2026-09-02', rows)},
    ],
  };
}

test('a period after the data or in a gap between accounts says why there is none and names the nearest one with data', async ({
  page,
  bankData,
}) => {
  await bankData(withoutAugust());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends');
  await expect(page.getByRole('region', {name: 'Spent in November 2026'})).toContainText(
    'No data yetYour data ends on 28 October 2026.Show October 2026',
  );
  await page.goto('/trends?period=2026-08-01');
  await expect(page.getByRole('region', {name: 'Spent in August 2026'})).toContainText(
    'These days are missing',
  );
});

for (const {width, text, view, shows} of [
  {width: 390, text: '100%', view: '', shows: 'spending'},
  {width: 390, text: '150%', view: '', shows: 'spending'},
  {width: 1440, text: '100%', view: '', shows: 'spending'},
  {width: 1440, text: '100%', view: '&view=income', shows: 'income'},
  {width: 1440, text: '100%', view: '&view=balance', shows: 'the balance'},
])
  test(`at ${width}px and ${text} text a first visit to ${shows} in a month without data says so once, below the note on an old account`, async ({
    page,
    bankData,
  }) => {
    await bankData(withoutAugust());
    await setTextSize(page, text);
    await page.setViewportSize({width, height: 900});
    await page.clock.install({time: HOME_NOW});
    await recordPlaces(page);
    (
      await staggerHome(page, [
        ['**/bank-transactions/period-spending?**', 100],
        ['**/bank-connections/coverage?**', 600],
        ['**/bank-transactions/spending-pace?**', 900],
      ])
    ).release();
    await page.goto(`/trends?period=2026-08-01${view}`);
    await expect(page.getByRole('main')).toContainText('no data after 31 Jul');
    await expect(page.getByText('These days are missing')).toBeVisible();
    await expectLoaded(page);
    expect(await movedPlaces(page)).toEqual([]);
    const others = (await placedOn(page)).filter(({what}) => /: (p|span) No /.test(what));
    expect(others.map(({what}) => what)).toEqual([]);
  });
