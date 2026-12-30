import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {expect, test, transactionDetails, transactionList} from '../../fixtures';
import {atTextSize, boxOf, linesOf, pageScroller} from '../../utils/layout';
import {chooseCategory} from '../../utils/transaction-details';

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
        alias: 'Dollars',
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

test('links the other side of an exchange both ways', async ({page, bankData}) => {
  const {outgoing, incoming} = await createExchanges(bankData);
  await page.setViewportSize({width: 1280, height: 400});
  await page.goto(`/transactions?transactionId=${outgoing}`);
  const details = transactionDetails(page);
  await expect(details.amount).toHaveText('-€80.00');
  await expect(details.facts).toContainText('16 Aug 2026');
  await expect(details.field('Type')).toContainText('Currency exchange');
  await expect(details.note).toBeVisible();
  await expect(details.tags).toBeVisible();
  await expect(details.category).toHaveCount(0);
  await expect(details.root.getByText('In totals', {exact: true})).toHaveCount(0);
  await expect(details.inTotals).toHaveCount(0);
  await expect(details.otherSide).toHaveText('Other sideDollars · +$92.00');
  await expect(details.otherSide.locator('bdi')).toHaveText('Dollars');
  const scroller = pageScroller(page);
  await expect(transactionList(page).rows.first()).toBeVisible();
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  const listTop = await scroller.evaluate((element) => element.scrollTop);
  expect(listTop).toBeGreaterThan(0);
  await details.otherSide.click();

  await expect(page).toHaveURL(new RegExp(`open=transaction.${incoming}`));
  await expect(details.amount).toContainText('92');
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(listTop);
  await expect(details.otherSide).toHaveText('Other sideTravel · -€80.00');
  await details.otherSide.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${outgoing}`));
});

for (const text of [150, 200])
  test(`at ${text}% text, no line of an exchange starts with the dot between two facts`, async ({
    page,
    bankData,
  }) => {
    const {outgoing} = await createExchanges(bankData);
    await page.goto(`/transactions?transactionId=${outgoing}`);
    const details = transactionDetails(page);
    await expect(details.facts).toContainText('16 Aug 2026');
    await expect(details.otherSide).toHaveText('Other sideDollars · +$92.00');
    const starts: string[] = [];
    await atTextSize(page, text, async () => {
      for (const width of [250, 270, 290, 310, 330, 350, 370, 390]) {
        await page.setViewportSize({width, height: 844});
        for (const line of [details.facts, details.otherSide])
          starts.push(...(await linesOf(line)).map((words) => words[0]));
      }
    });
    expect(starts).not.toContain('·');
  });

test('an exchange whose category was set by hand shows it, and the category can be changed', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          {...exchangeLeg('-80.00', '2026-08-16'), category: 'TRAVEL', categorySource: 'MANUAL'},
        ],
      },
      {currency: 'USD', transactions: [exchangeLeg('92.00', '2026-08-16', 'USD')]},
    ],
  });
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.field('Type')).toContainText('Currency exchange');
  await expect(details.category).toHaveText('CategoryTravel');
  await chooseCategory(page, 'Services');
  await details.update.click();
  await expect(details.category).toContainText('Services');
});

test('says when the other side is not matched', async ({page, bankData}) => {
  const {unmatched} = await createExchanges(bankData);
  await page.goto(`/transactions?transactionId=${unmatched}`);
  const details = transactionDetails(page);
  await expect(details.field('Other side')).toContainText('Not matched');
  await expect(details.otherSide).toHaveCount(0);
});

test('fits the other side on a phone', async ({page, bankData}) => {
  const {outgoing} = await createExchanges(bankData);
  await page.setViewportSize({width: 393, height: 852});
  await page.goto(`/transactions?transactionId=${outgoing}`);
  const otherSide = transactionDetails(page).otherSide;
  await expect(otherSide).toBeVisible();
  await expect
    .poll(() =>
      otherSide
        .locator('span')
        .evaluateAll((spans) => spans.every((span) => span.scrollWidth <= span.clientWidth)),
    )
    .toBe(true);
  expect((await boxOf(otherSide)).width).toBeLessThanOrEqual(393);
});
