import type {TestBankTransactionInput} from '@wisp/contracts';

import {fetchedThrough, payments} from '../../data/recurring-bank-data.data';
import {expect, merchantDetails, test, transactionDetails} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {chooseCategory} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const MERCHANT = 'Example Subscription';
const TODAY = '2026-11-02';
const SERIES = payments(MERCHANT, 'ENTERTAINMENT', [
  ['2026-10-29', '-12.99'],
  ['2026-09-29', '-11.49'],
  ['2026-08-29', '-12.99'],
  ['2026-07-29', '-10.99'],
  ['2026-06-29', '-9.99'],
]);
const ONE_OFF = payments(MERCHANT, 'ENTERTAINMENT', [['2026-08-15', '-54.00']]);

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
});

for (const {what, transaction, value, reason} of [
  {
    what: 'suggested by AI',
    transaction: {category: 'GROCERIES', categorySource: 'AI'},
    value: 'Groceries',
    reason: 'Suggested by AI',
  },
  {
    what: 'taken from earlier choices',
    transaction: {category: 'GROCERIES', categorySource: 'HISTORY'},
    value: 'Groceries',
    reason: 'From your history',
  },
  {
    what: 'whose latest check failed',
    transaction: {category: 'GROCERIES', categoryStatus: 'FAILED', categorySource: 'AI'},
    value: 'Groceries',
    reason: 'Categorization failed. Choose a category.',
  },
  {
    what: 'waiting for the AI allowance',
    transaction: {category: null, categoryStatus: 'PENDING', categoryWaitingUntil: '2026-12-03'},
    value: 'Choose category',
    reason: 'Waiting until 3 Dec',
  },
  {
    what: 'chosen by hand',
    transaction: {category: 'GROCERIES', categorySource: 'MANUAL'},
    value: 'Groceries',
    reason: '',
  },
] satisfies {
  what: string;
  transaction: Partial<TestBankTransactionInput>;
  value: string;
  reason: string;
}[])
  test(`a category ${what} says where it comes from under it`, async ({page, bankData}) => {
    await page.setViewportSize({width: 390, height: 844});
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactions: [
            {
              amount: '-10.00',
              bookingDate: '2026-10-20',
              description: 'Example Shop',
              ...transaction,
            },
          ],
        },
      ],
    });
    await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
    await expect(transactionDetails(page).category).toHaveText(`Category${value}${reason}`);
  });

for (const viewport of [
  {width: 1280, height: 900},
  {width: 390, height: 500},
])
  test(`at ${viewport.width}px a payment shows the recurring ones around it without the one-off between them, and pressing one opens it at the top`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize(viewport);
    const {bankAccounts} = await bankData(fetchedThrough(TODAY, [...SERIES, ...ONE_OFF]));
    const ids = bankAccounts[0].transactionIds;
    await page.goto(`/transactions?transactionId=${ids[2]}`);
    const details = transactionDetails(page);
    await expect(details.series).toContainText(/Monthly · Next expected \d+ Nov 2026/);
    await expect(details.aroundRows).toHaveText([
      /^29 Sep.*€1\.50 less than before-€11\.49$/,
      /^29 Aug.*This payment · €2\.00 more than before-€12\.99$/,
      /^29 Jul.*€1\.00 more than before-€10\.99$/,
    ]);
    await expect(details.allAround).toHaveText('All 5 payments');
    await expect(details.merchant).toContainText('6 transactions');
    await details.aroundRows.first().click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${ids[1]}`));
    await expect(details.amount).toHaveText('-€11.49');
    await expect(details.step).toBeFocused();
    await expect(details.title).toBeInViewport();
  });

test('a one-off shows its merchant’s payments around it without comparing them, and All payments lists them', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, [...SERIES, ...ONE_OFF]));
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[5]}`);
  const details = transactionDetails(page);
  await expect(details.series).toHaveCount(0);
  await expect(details.aroundRows).toHaveText([
    /^29 Aug.*-€12\.99$/,
    /^15 Aug.*This payment.*-€54\.00$/,
    /^29 Jul.*-€10\.99$/,
  ]);
  await expect(details.around).not.toContainText('than before');
  await details.allAround.click();
  await expect(page).toHaveURL(/[?&]merchantGroup=/);
});

test('the only payment to a merchant says it is the first', async ({page, bankData}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, ONE_OFF));
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.around).toContainText(
    `First payment to ${MERCHANT}. Later ones will show up here.`,
  );
  await expect(details.allAround).toHaveCount(0);
});

test('the payments around one that can’t be loaded say so in the room they take, and Try again brings them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1280, height: 900});
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES));
  let failing = true;
  await rateLimited(page, /\/bank-transactions\?.*recurringSeriesKey/, {when: () => failing});
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const {around, aroundRows, root} = transactionDetails(page);
  await expect(around.getByText("Couldn't load the payments around this one")).toBeVisible();
  await animationsSettled(root);
  const before = await boxOf(around);
  failing = false;
  await around.getByRole('button', {name: 'Try again'}).click();
  await expect(aroundRows).toHaveCount(3);
  expect(layoutShifts(before, await boxOf(around))).toEqual([]);
});

test('recurring details and a merchant that can’t be loaded each say so in their place, and Try again brings them', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES));
  let failing = true;
  const when = () => failing;
  const {root, series, merchant} = transactionDetails(page);
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  await expect(series).toBeVisible();
  await rateLimited(page, /\/bank-transactions\/[^/]+\/recurring/, {when});
  await rateLimited(page, /\/merchants\/[^/?]+$/, {when});
  await page.reload();
  await expect(root.getByText("Couldn't load recurring details")).toBeVisible();
  await expect(root.getByText("Couldn't load this merchant")).toBeVisible();
  failing = false;
  const again = root.getByRole('button', {name: 'Try again'});
  await again.first().click();
  await expect(series).toBeVisible();
  await again.last().click();
  await expect(merchant).toContainText(MERCHANT);
});

test('a correction that takes a payment out of its recurring payment shows the merchant’s payments around it', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES.slice(0, 3)));
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.series).toBeVisible();
  await chooseCategory(page, 'Refund');
  await details.update.click();
  await expect(details.series).toHaveCount(0);
  await expect(details.aroundRows).toHaveCount(3);
  await expect(details.around).not.toContainText('than before');
});

test('similar transactions are ticked by their present category in one press, and saved with the change', async ({
  page,
  bankData,
}) => {
  const name = 'Example Market';
  const {bankAccounts} = await bankData(
    fetchedThrough(TODAY, [
      ...payments(name, 'SERVICES', [['2026-10-20', '-10.00']]),
      ...payments(name, 'GROCERIES', [
        ['2026-10-19', '-11.00'],
        ['2026-10-17', '-12.00'],
        ['2026-10-14', '-13.00'],
      ]),
      ...payments(name, 'SHOPPING', [['2026-10-12', '-14.00']]),
    ]),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await chooseCategory(page, 'Eating out');
  const boxes = details.similar.getByRole('checkbox');
  await expect(boxes).toHaveCount(5);
  const all = details.similar.getByRole('checkbox', {name: 'All 3 in Groceries'});
  await expect(boxes.and(page.getByRole('checkbox', {checked: true}))).toHaveCount(0);
  await all.click();
  await expect(details.update).toHaveAccessibleName('Update 4 transactions');
  await boxes.nth(1).click();
  await expect(all).not.toBeChecked();
  await expect(details.update).toHaveAccessibleName('Update 3 transactions');
  await all.click();
  await details.update.click();
  await expect(details.category).toContainText('Eating out');
  await details.merchant.click();
  await expect(merchantDetails(details.root).rows.filter({hasText: 'Eating out'})).toHaveCount(4);
});
