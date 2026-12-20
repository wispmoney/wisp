import type {Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {expect, test, transactionDetails, transactionList} from '../../fixtures';
import {boxOf, pageScroller} from '../../utils/layout';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const exchangeLeg = (amount: string, bookingDate: string, currency?: string) => ({
  amount,
  bookingDate,
  currency,
  description: 'Exchanged to USD',
});

async function createExchanges(bankData: BankData) {
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        alias: 'Travel',
        transactions: [
          exchangeLeg('-80.00', '2026-08-16'),
          exchangeLeg('-30.00', '2026-08-14'),
          ...Array.from({length: 12}, (_, index) => ({
            amount: '-5.00',
            bookingDate: `2026-08-${String(index + 1).padStart(2, '0')}`,
            description: `Example Shop ${index + 1}`,
          })),
        ],
      },
      {
        currency: 'USD',
        transactions: [
          exchangeLeg('92.00', '2026-08-16', 'USD'),
          exchangeLeg('17.00', '2026-08-14', 'USD'),
          exchangeLeg('17.00', '2026-08-14', 'USD'),
        ],
      },
    ],
  });
  const [travel, dollars] = bankAccounts;
  return {
    outgoing: travel.transactionIds[0],
    unmatched: travel.transactionIds[1],
    incoming: dollars.transactionIds[0],
  };
}

const exchangePanel = (page: Page) =>
  transactionDetails(page).root.getByRole('region', {name: 'Internal movement'});

test('links the other side of an exchange both ways', async ({page, bankData}) => {
  const {outgoing, incoming} = await createExchanges(bankData);
  await page.setViewportSize({width: 1280, height: 400});
  await page.goto(`/transactions?transactionId=${outgoing}`);
  const details = transactionDetails(page);
  const exchange = exchangePanel(page);
  await expect(details.amount).toHaveText('-€80.00');
  await expect(details.property('Date')).toContainText('16 Aug 2026');
  await expect(details.property('Type')).toContainText('Currency exchange');
  await expect(details.note).toBeVisible();
  await expect(details.addTag).toBeVisible();
  await expect(exchange.getByRole('heading', {name: 'One currency to another'})).toBeVisible();
  await expect(exchange).toContainText('Excluded from income and spending');
  await expect(details.leaveOut).toHaveCount(0);
  await expect(details.root.getByRole('switch', {name: 'Own transfer'})).toHaveCount(0);

  await expect(details.otherSide).toHaveAccessibleName('Open the other side: Example Bank, $92.00');
  await expect(details.otherSide.getByText('Example Bank', {exact: true})).toBeVisible();
  await expect(details.otherSide.getByText('To · USD', {exact: true})).toBeVisible();
  const scroller = pageScroller(page);
  await expect(transactionList(page).rows.first()).toBeVisible();
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  const listTop = await scroller.evaluate((element) => element.scrollTop);
  expect(listTop).toBeGreaterThan(0);
  await details.otherSide.click();

  await expect(page).toHaveURL(new RegExp(`transactionId=${incoming}`));
  await expect(details.amount).toContainText('92');
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(listTop);
  await expect(details.otherSide).toHaveAccessibleName('Open the other side: Travel, -€80.00');
  await expect(details.otherSide.getByText('Travel', {exact: true})).toBeVisible();
  await details.otherSide.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${outgoing}`));
});

test('says when the other side is not matched', async ({page, bankData}) => {
  const {unmatched} = await createExchanges(bankData);
  await page.goto(`/transactions?transactionId=${unmatched}`);
  const exchange = exchangePanel(page);
  await expect(exchange).toContainText('Other side not matched');
  await expect(exchange.getByRole('link')).toHaveCount(0);
});

test('fits the other side on mobile', async ({page, bankData}) => {
  const {outgoing} = await createExchanges(bankData);
  await page.setViewportSize({width: 393, height: 852});
  await page.goto(`/transactions?transactionId=${outgoing}`);
  const exchange = exchangePanel(page);
  const otherSide = transactionDetails(page).otherSide;
  await expect(otherSide).toBeVisible();
  await expect
    .poll(() => otherSide.evaluate((element) => element.scrollWidth <= element.clientWidth))
    .toBe(true);
  expect((await boxOf(exchange)).width).toBeLessThanOrEqual(393);
});
