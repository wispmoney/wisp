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
  const failed = page.getByText("Couldn't load this merchant", {exact: true});
  await expect(details.step).toHaveText('Merchant');
  await expect(failed).toHaveCount(1);
  await details.back.click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.merchant).toBeFocused();
  await expect(details.amount).toHaveText('-€8.00');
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

  const merchant = merchantDetails(details.root);
  await expect(merchant.name(OUTFITTER)).toBeVisible();
  await expect(merchant.total).toHaveText('€40.00');
  await expect(merchant.factLabels).toHaveText(['Average', 'Paid on', 'Refunded']);
  await expect(merchant.factValues).toHaveText(['€60.00', '10 Mar 2025', '€20.00']);
  await expect(merchant.all).toHaveText('All 2');
  await expect(merchant.rows).toHaveText([
    new RegExp(`^${OUTFITTER}14 Mar 2025 · This payment.*\\+€20\\.00$`),
    new RegExp(`^${OUTFITTER}10 Mar 2025.*-€60\\.00$`),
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
  const details = transactionDetails(page);
  const {merchant: row} = details;
  const merchant = merchantDetails(details.root);
  await page.goto(`/transactions?transactionId=${hidden}`);
  await expect(row).toHaveText(`Merchant${OUTFITTER} · 3 transactions`);
  await row.click();
  await expect(merchant.total).toHaveText('3 payments');
  await expect(merchant.caption).toHaveText('Not in totals · since Sep 2026');
  await expect(merchant.all).toHaveText('All 3');
  await expect(merchant.factLabels).toHaveCount(0);
  await expect(merchant.overTime).toHaveCount(0);

  await page.goto(`/transactions?transactionId=${shown}`);
  await expect(row).toHaveText(`Merchant${BURGER} · 4 transactions`);
  await row.click();
  await expect(merchant.total).toHaveText('€8.00');
  await expect(merchant.caption).toHaveText('Spent across 1 payment since Oct 2026');
  await expect(merchant.factLabels).toHaveText(['Average', 'Paid on', 'Not in totals']);
  await expect(merchant.factValues).toHaveText(['€8.00', '5 Oct 2026', '3 transactions']);
  await expect(merchant.all).toHaveText('All 4');
  await expect(merchant.overTime).toBeVisible();
  await merchant.foldNames.click();
  await expect(merchant.names).toHaveText([
    `${BURGER_ONLINE}3 payments · last 9 Oct`,
    `${BURGER_NL}1 payment · last 5 Oct€8.00`,
  ]);
});
