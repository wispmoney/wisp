import type {TestBankAccountInput} from '@wisp/contracts';
import {format, subDays} from 'date-fns';

import {API_URL, accountsPage, expect, home, test} from '../../fixtures';
import {holdRequests, mockBankRefresh} from '../../utils/api-mocks';

const daysAgo = (days: number) => format(subDays(new Date(), days), 'yyyy-MM-dd');
const today = daysAgo(0);
const ONE_DAY = 'The line starts once Wisp knows your balance on a second day.';
const NEW: TestBankAccountInput = {
  name: 'Example Fund',
  balance: '2500.00',
  transactionsFetchedThrough: today,
  transactions: [],
};

test.use({serviceWorkers: 'block', viewport: {width: 1440, height: 900}});

test('a balance known on one day has a sentence in place of its line and ranges, in the total and the details', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  const {bankAccounts} = await bankData({bankName: 'Example Bank', accounts: [NEW]});
  const release = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`);
  const {total, panel, totalFigure, ...parts} = accountsPage(page);
  const expectSentences = async () => {
    await expect(totalFigure).toHaveText('€2,500.00');
    for (const part of [total, panel]) {
      await expect(part.getByText(ONE_DAY, {exact: true})).toBeVisible();
      await expect(parts.balanceRange(part)).toHaveCount(0);
      await expect(part.getByTestId('chart-room')).toHaveCount(0);
    }
  };
  try {
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    await expectSentences();
  } finally {
    release();
  }
  await expect(total).not.toHaveAttribute('aria-busy');
  await expectSentences();
});

test('a balance known since this week is drawn by day, without ranges that would show one point', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  await page.clock.setFixedTime(new Date(`${format(new Date(), 'yyyy-MM')}-20T10:00:00`));
  const month = today.slice(0, 7);
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        ...NEW,
        transactionsFetchedThrough: `${month}-20`,
        transactions: [{amount: '-10.00', bookingDate: `${month}-16`}],
      },
    ],
  });
  await page.goto('/accounts');
  const {total, balanceLine, balanceRange} = accountsPage(page);
  await expect(balanceLine(total)).toHaveAccessibleName('Total balance at the end of each day');
  await expect(balanceLine(total)).toHaveAttribute('aria-valuemax', '5');
  await expect(balanceRange(total)).toHaveCount(0);
});

test('on the first day of a month Home and Trends say when the line starts, and a finished day has none', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-01T10:00:00Z'));
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        ...NEW,
        transactionsFetchedThrough: '2026-11-01',
        transactions: ['2026-10-10', '2026-11-01'].map((bookingDate) => ({
          amount: '-10.00',
          bookingDate,
          category: 'GROCERIES',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
        })),
      },
    ],
  });
  await page.goto('/');
  const starts = "The line starts once there's a second day.";
  const {spending, figure, chart} = home(page);
  await expect(figure).toHaveText('€10.00');
  await expect(spending.getByText(starts, {exact: true})).toBeVisible();
  await expect(chart).toHaveCount(0);
  await page.goto('/trends');
  await expect(page.getByText(starts, {exact: true})).toBeVisible();
  await page.goto('/trends?interval=custom&period=2026-10-10&to=2026-10-10');
  await expect(page.getByText('A line needs at least two days.', {exact: true})).toBeVisible();
  await page.goto('/trends?interval=month&period=2026-10-01');
  await expect(page.getByRole('slider').first()).toBeVisible();
});
