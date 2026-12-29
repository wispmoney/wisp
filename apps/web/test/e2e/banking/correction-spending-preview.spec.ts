import type {Page} from '@playwright/test';
import type {BankTransactionBreakdown, TestBankDataRequest} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  filterPanel,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {allOf, animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {BREAKDOWN_URL, type BankData, NOW, payment, row} from '../../utils/transaction-correction';
import {chooseCategory} from '../../utils/transaction-details';
import {filterChip} from '../../utils/transaction-filters';
import {startMonthOn} from '../../utils/trends';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

async function groceriesInDecember(page: Page) {
  const query = 'interval=month&by=category&from=2026-12-01&to=2026-12-10&asOf=2026-12-10';
  const response = await page.request.get(`${API_URL}/bank-transactions/breakdown?${query}`);
  const {periods} = (await response.json()) as BankTransactionBreakdown;
  return Number(periods[0].parts.find(({key}) => key === 'GROCERIES')?.amount ?? 0);
}

async function reviewEverySimilar(
  page: Page,
  bankData: BankData,
  accounts: TestBankDataRequest['accounts'],
  hiddenAccount?: number,
) {
  const {connectionId, bankAccounts} = await bankData({accounts});
  if (hiddenAccount !== undefined) {
    const hidden = await page.request.patch(
      `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[hiddenAccount].id}`,
      {headers: APP_ORIGIN_HEADERS, data: {isHidden: true}},
    );
    expect(hidden.status()).toBe(200);
  }
  await page.clock.setFixedTime(NOW);
  await page.goto('/transactions');
  await expect(transactionList(page).rows.first()).toBeVisible();
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await chooseCategory(page, 'Groceries');
  await expect(details.similar).toBeVisible();
  for (const similar of await allOf(details.similar.getByRole('checkbox'))) await similar.click();
  return details;
}

const FETCHED = {transactionsFetchedThrough: '2026-12-10'};

for (const {similar, accounts, hiddenAccount, preview, after} of [
  {
    similar: 'on a hidden account',
    accounts: [
      {...FETCHED, transactions: [payment('2026-12-02', '-12.40')]},
      {...FETCHED, transactions: [payment('2026-12-05', '-8.10')]},
    ],
    hiddenAccount: 1,
    preview: 'Uncategorized€12.40 becomes €0.00Groceries€0.00 becomes €12.40',
    after: 12.4,
  },
  {
    similar: 'left out of totals',
    accounts: [
      {
        ...FETCHED,
        transactions: [
          payment('2026-12-02', '-12.40'),
          payment('2026-12-05', '-8.10', {leftOutOfTotals: true}),
        ],
      },
    ],
    preview: 'Uncategorized€12.40 becomes €0.00Groceries€0.00 becomes €12.40',
    after: 12.4,
  },
  {
    similar: 'with only a value date',
    accounts: [
      {
        ...FETCHED,
        transactions: [
          payment('2026-12-02', '-12.40'),
          payment('2026-12-05', '-8.10', {bookingDate: null, valueDate: '2026-12-05'}),
        ],
      },
    ],
    preview: 'Uncategorized€20.50 becomes €0.00Groceries€0.00 becomes €20.50',
    after: 20.5,
  },
  {
    similar: 'in another currency',
    accounts: [
      {
        ...FETCHED,
        transactions: [
          payment('2026-12-02', '-12.40'),
          payment('2026-12-05', '-9.99', {
            currency: 'USD',
            instructedAmount: '9.19',
            instructedCurrency: 'EUR',
          }),
        ],
      },
    ],
    preview: 'Uncategorized€21.59 becomes €0.00Groceries€0.00 becomes €21.59',
    after: 21.59,
  },
  {
    similar: 'dated after the last day every account has data for',
    accounts: [
      {
        ...FETCHED,
        transactions: [payment('2026-12-02', '-12.40'), payment('2026-12-09', '-8.10')],
      },
      {
        transactionsFetchedThrough: '2026-12-08',
        transactions: [
          payment('2026-12-01', '-5.00', {
            description: 'Example Hardware',
            counterpartyName: 'Example Hardware',
            category: 'SHOPPING',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          }),
        ],
      },
    ],
    preview: 'Uncategorized€12.40 becomes €0.00Groceries€0.00 becomes €12.40',
    after: 12.4,
  },
  {
    similar: 'dated after today',
    accounts: [
      {
        ...FETCHED,
        transactions: [payment('2026-12-02', '-12.40'), payment('2026-12-20', '-8.10')],
      },
    ],
    preview: 'Uncategorized€12.40 becomes €0.00Groceries€0.00 becomes €12.40',
    after: 12.4,
  },
])
  test(`with a similar transaction ${similar} ticked, the preview shows what the month shows after saving`, async ({
    page,
    bankData,
  }) => {
    const details = await reviewEverySimilar(page, bankData, accounts, hiddenAccount);
    await expect(details.effect).toContainText(preview);

    await details.button('Update 2 transactions').click();
    await expect(details.undo).toBeVisible();
    expect(await groceriesInDecember(page)).toBe(after);
  });

test("when only a similar transaction can change the month's spending and that can't load, the review says so, and Try again brings the effect", async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        ...FETCHED,
        transactions: [
          payment('2026-12-09', '20.00', {category: 'TRANSFER_IN', categoryStatus: 'COMPLETED'}),
          payment('2026-12-08', '5.00', {category: 'REFUND', categoryStatus: 'COMPLETED'}),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.amount).toContainText('€20.00');
  await rateLimited(page, BREAKDOWN_URL, {times: 1});
  await chooseCategory(page, 'Income');
  const failure = details.root.getByText(
    "Couldn't load this month's spending, so its effect isn't shown.",
  );
  await expect(failure).toBeVisible();
  await details.button('Try again').click();
  await expect(failure).toHaveCount(0);
  await expect(details.effect).toHaveCount(0);
  await expect(details.similar.getByRole('checkbox')).toHaveAccessibleName(/5\.00 in December$/);
});

test('with months that start on the 25th, the effect and the ready-made dates count that month, and the effect says how many ticked ones are in others', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        ...FETCHED,
        transactions: [
          payment('2026-11-18', '-2.00', {leftOutOfTotals: true}),
          payment('2026-11-20', '-4.00'),
          payment('2026-11-24', '-3.00'),
          payment('2026-11-26', '-8.10'),
          payment('2026-12-02', '-12.40'),
        ],
      },
    ],
  });
  await startMonthOn(page, 25);
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({width: 320, height: 844});
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await chooseCategory(page, 'Groceries');
  await expect(details.effect).toHaveAccessibleName('25 Nov – 24 Dec · All visible accounts');
  await expect(details.effect).toContainText('Uncategorized€20.50 becomes €8.10');

  const similar = (name: RegExp) => details.similar.getByRole('checkbox', {name});
  const elsewhere = details.effect.getByRole('status');
  const reviewPlaces = () => Promise.all([details.effect, similar(/^All 4/)].map(boxOf));
  await animationsSettled(details.root);
  const still = await reviewPlaces();
  for (const [tick, will, line] of [
    [/-€8\.10/, '€0.00', ''],
    [/-€3\.00/, '€0.00', "1 of these is in another month, so it doesn't count here."],
    [/-€8\.10/, '€8.10', "1 of these is in another month, so it doesn't count here."],
    [/-€2\.00/, '€8.10', "2 of these are in other months, so they don't count here."],
    [/^All 4/, '€0.00', "3 of these are in other months, so they don't count here."],
    [/^All 4/, '€8.10', ''],
  ] as const) {
    await similar(tick).click();
    await expect(details.effect).toContainText(`Uncategorized€20.50 becomes ${will}`);
    await expect(elsewhere).toHaveText(line);
    expect(layoutShifts(still, await reviewPlaces())).toEqual([]);
  }

  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  await filterPanel(page).open('Dates');
  const {root} = filterPanel(page);
  const thisMonth = root.getByRole('button', {name: 'This month 25 Nov – 24 Dec', exact: true});
  const lastYear = root.getByRole('button', {name: /^Last year 25 Jan 2025 – 24 Jan 2026$/});
  const places = async () => [await boxOf(thisMonth), await boxOf(lastYear)];
  await animationsSettled(root);
  const before = await places();
  await thisMonth.click();
  await expect(thisMonth).toHaveAttribute('aria-pressed', 'true');
  expect(layoutShifts(before, await places())).toEqual([]);
  await filterPanel(page).close();
  await expect(filterChip(page, 'This month')).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(2);
});
