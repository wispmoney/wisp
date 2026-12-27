import {
  BURGER,
  MERCHANTS_NOW,
  burgerPayment,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {expect, merchantPanel, test, transactionList} from '../../fixtures';
import {refocus} from '../../utils/saved-data';
import {byMerchant, merchantIdOf, shownPeriod, startMonthOn} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const paymentsAroundMonthEnds = () =>
  fetchedToday([
    burgerPayment('2026-10-02', '-256.00'),
    burgerPayment('2026-09-28', '-128.00'),
    burgerPayment('2026-02-28', '-32.00'),
    burgerPayment('2026-02-27', '-16.00'),
    burgerPayment('2026-01-31', '-8.00'),
    burgerPayment('2026-01-30', '-4.00'),
    burgerPayment('2025-12-31', '-2.00'),
    burgerPayment('2025-12-25', '-1.00'),
    burgerPayment('2025-12-24', '-0.50'),
  ]);

test.beforeEach(async ({page, bankData}) => {
  await page.clock.install({time: MERCHANTS_NOW});
  await bankData(paymentsAroundMonthEnds());
});

for (const {startDay, start, month, back, amount, count} of [
  {
    startDay: 25,
    start: '2025-12-25',
    month: '25 Dec 2025 – 24 Jan 2026',
    back: 9,
    amount: '€3.00',
    count: 2,
  },
  {
    startDay: 31,
    start: '2025-12-31',
    month: '31 Dec 2025 – 30 Jan 2026',
    back: 9,
    amount: '€6.00',
    count: 2,
  },
  {
    startDay: 31,
    start: '2026-01-31',
    month: '31 Jan – 27 Feb',
    back: 8,
    amount: '€24.00',
    count: 2,
  },
])
  test(`with months from day ${startDay}, ${month} is the same amount in Trends, in the merchant’s bar and in its transactions`, async ({
    page,
  }) => {
    await startMonthOn(page, startDay);
    await page.goto(`/trends?period=${start}&by=merchant`);
    await expect(shownPeriod(page, month)).toBeVisible();
    const row = byMerchant(page).getByRole('listitem').filter({hasText: BURGER});
    await expect(row).toContainText(amount);
    await row.getByRole('link').click();

    const details = merchantPanel(page);
    await expect(details.bars).toHaveCount(back + 2);
    await details.chart.focus();
    for (let step = 0; step < back; step++) await page.keyboard.press('ArrowLeft');
    await expect(details.reading).toHaveText(new RegExp(`^${month}\\s*${amount}$`));
    await details.showTransactions.click();
    const list = transactionList(page);
    await expect(list.rows).toHaveCount(count);
    await expect(list.summary).toContainText(`Spent ${amount}`);
  });

test('a month start chosen on another device moves the months and years of the open merchant', async ({
  page,
}) => {
  await page.goto(`/trends/categories/EATING_OUT?merchant=${await merchantIdOf(page, BURGER)}`);
  const {reading, interval} = merchantPanel(page);
  await expect(reading).toHaveText(/^October 2026, so far\s*€256\.00$/);
  await startMonthOn(page, 25);
  await refocus(page);
  await expect(reading).toHaveText(/^25 Sep – 24 Oct, so far\s*€384\.00$/);
  await interval('Year').click();
  await expect(reading).toHaveText(/^25 Jan 2026 – 24 Jan 2027, so far\s*€444\.00$/);
  await interval('Week').click();
  await expect(reading).toHaveText(/^12 – 18 Oct, so far\s*€0\.00$/);
});
