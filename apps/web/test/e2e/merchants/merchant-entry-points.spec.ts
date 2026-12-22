import {
  BURGER,
  BURGER_NL,
  BURGER_ONLINE,
  MERCHANTS_NOW,
  burgerPayment,
  burgerYear,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {expect, merchantDetails, test, transactionDetails} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';
import {openSeries} from '../../utils/recurring';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const MERCHANT = /\/merchants\/(?!ranking)[^/?]+$/;
const OUTFITTER = 'Example Outfitter';

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(MERCHANTS_NOW);
});

test('a merchant that fails to load says so once and goes back to the transaction', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedToday(burgerYear()));
  await errorReply(page, MERCHANT, {body: {statusCode: 500, message: 'Internal server error'}});
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await details.merchant.click();
  const merchant = details.root.getByRole('region', {name: 'Merchant', exact: true});
  await expect(merchant.getByText("Couldn't load this merchant", {exact: true})).toHaveCount(1);
  await expect(page.getByText("Couldn't load this merchant", {exact: true})).toHaveCount(1);
  await merchant.getByRole('button', {name: 'Transaction', exact: true}).click();
  await expect(merchant).toHaveCount(0);
  await expect(details.amount).toHaveText('-€8.00');
});

test('a payment opened from Recurring opens payments from its merchant in place', async ({
  page,
  bankData,
}) => {
  const dates = ['04-17', '05-15', '06-12', '07-10', '08-07', '09-04', '10-02'];
  const {bankAccounts} = await bankData(
    fetchedToday([
      burgerPayment('2026-10-05', '10.00'),
      ...dates
        .reverse()
        .map((date) => burgerPayment(`2026-${date}`, '-24.00', BURGER_NL, {category: 'SERVICES'})),
    ]),
  );
  const [refund, latest] = bankAccounts[0].transactionIds;
  await page.goto('/recurring');
  await openSeries(page, BURGER);
  const key = new URL(page.url()).searchParams.get('series')!;
  const address = `/recurring?series=${key}&payment=${latest}`;
  await page.goto(address);
  const payment = page.getByRole('complementary', {name: 'Recurring payment'});
  const merchantRow = payment.getByRole('button', {name: /^Merchant /});
  await merchantRow.click();
  const merchant = merchantDetails(page.getByRole('region', {name: 'Merchant', exact: true}));
  await merchant.rows.filter({hasText: 'This payment'}).click();
  await expect(merchant.root).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Back to recurring payment'})).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname + url.search).toBe(address);

  await merchantRow.click();
  await merchant.rows.filter({hasText: '+€10.00'}).click();
  await expect(merchant.root).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`^[^?]*/recurring\\?series=${key}&payment=${refund}$`));
  await expect(payment.locator('header').getByRole('paragraph').nth(1)).toHaveText('+€10.00');
  await page.getByRole('button', {name: 'Back to recurring payment'}).click();
  await expect(page).toHaveURL(new RegExp(`^[^?]*/recurring\\?series=${key}$`));
});

test('a refund’s details open its merchant, whose total is what was paid less the refund', async ({
  page,
  bankData,
}) => {
  const outfitter = {counterpartyName: OUTFITTER, description: OUTFITTER, merchant: undefined};
  const {bankAccounts} = await bankData(
    fetchedToday([
      burgerPayment('2025-03-14', '20.00', BURGER_NL, outfitter),
      burgerPayment('2025-03-10', '-60.00', BURGER_NL, {...outfitter, category: 'SHOPPING'}),
    ]),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.amount).toHaveText('+€20.00');
  await expect(details.heading(OUTFITTER)).toBeVisible();
  await expect(details.merchant).toContainText(OUTFITTER);
  await details.merchant.click();

  const merchant = merchantDetails(page.getByRole('region', {name: 'Merchant', exact: true}));
  await expect(merchant.name(OUTFITTER)).toBeVisible();
  await expect(merchant.total).toHaveText('€40.00');
  await expect(merchant.factLabels).toHaveText(['Average', 'Paid on', 'Refunded']);
  await expect(merchant.factValues).toHaveText(['€60.00', '10 Mar 2025', '€20.00']);
  await expect(merchant.transactionCount).toHaveText('2 transactions');
  await expect(merchant.rows).toHaveText([
    `${OUTFITTER}14 Mar 2025 · This payment+€20.00`,
    `${OUTFITTER}10 Mar 2025-€60.00`,
  ]);
  expect(
    await merchant.root.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
});

test('a payment on a hidden account opens a merchant with a count and no total, and one on a shown account totals only the shown ones and counts the others', async ({
  page,
  bankData,
}) => {
  const outfitter = {counterpartyName: OUTFITTER, description: OUTFITTER, merchant: undefined};
  const {bankAccounts} = await bankData({
    syncedAt: '2026-10-18T09:00:00.000Z',
    accounts: [
      {
        hidden: true,
        transactionsFetchedThrough: '2026-10-18',
        transactions: [
          burgerPayment('2026-10-12', '-20.00', BURGER_NL, outfitter),
          burgerPayment('2026-09-14', '-15.00', BURGER_NL, outfitter),
          burgerPayment('2026-09-10', '-15.00', BURGER_NL, outfitter),
          burgerPayment('2026-10-09', '-12.40', BURGER_ONLINE),
          burgerPayment('2026-10-02', '-12.40', BURGER_ONLINE),
          burgerPayment('2026-09-09', '-12.40', BURGER_ONLINE),
        ],
      },
      {
        transactionsFetchedThrough: '2026-10-18',
        transactions: [burgerPayment('2026-10-05', '-8.00')],
      },
    ],
  });
  const [hidden, shown] = bankAccounts.map(({transactionIds}) => transactionIds[0]);
  const {merchant: row} = transactionDetails(page);
  const merchant = merchantDetails(page.getByRole('region', {name: 'Merchant', exact: true}));
  await page.goto(`/transactions?transactionId=${hidden}`);
  await expect(row).toHaveText(`Merchant${OUTFITTER}3 payments since Sep 2026`);
  await row.click();
  await expect(merchant.total).toHaveText('3 payments');
  await expect(merchant.caption).toHaveText('Not in totals · since Sep 2026');
  await expect(merchant.transactionCount).toHaveText('3 transactions');
  await expect(merchant.factLabels).toHaveCount(0);
  await expect(merchant.overTime).toHaveCount(0);

  await page.goto(`/transactions?transactionId=${shown}`);
  await expect(row).toHaveText(`Merchant${BURGER}1 payment · €8.00 since Oct 2026`);
  await row.click();
  await expect(merchant.total).toHaveText('€8.00');
  await expect(merchant.caption).toHaveText('Spent across 1 payment since Oct 2026');
  await expect(merchant.factLabels).toHaveText(['Average', 'Paid on', 'Not in totals']);
  await expect(merchant.factValues).toHaveText(['€8.00', '5 Oct 2026', '3 transactions']);
  await expect(merchant.transactionCount).toHaveText('4 transactions');
  await expect(merchant.overTime).toBeVisible();
  await merchant.foldNames.click();
  await expect(merchant.names).toHaveText([
    `${BURGER_ONLINE}3 payments · last 9 Oct`,
    `${BURGER_NL}1 payment · last 5 Oct€8.00`,
  ]);
});
