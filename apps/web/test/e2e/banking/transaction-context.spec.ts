import type {Locator} from '@playwright/test';
import type {Page} from '@playwright/test';
import type {
  BankTransaction,
  BankTransactionTagsUpdate,
  BankTransactionsResponse,
  MerchantGroup,
  Tag,
  TagSaveRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {fetchedThrough, payments} from '../../data/recurring-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  merchantDetails,
  test,
  transactionDetails,
  transactionRow,
} from '../../fixtures';
import {holdRequests, mockApi, rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  atTextSize,
  boxOf,
  expectTextInside,
  layoutShifts,
  linesOf,
  setTextSize,
} from '../../utils/layout';
import {chooseCategory} from '../../utils/transaction-details';
import {detail} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const MERCHANT = 'Example Subscription';
const ONE_MERCHANT = /\/merchants\/[^/?]+$/;
const TODAY = '2026-11-02';
const SERIES = payments(MERCHANT, 'ENTERTAINMENT', [
  ['2026-10-29', '-12.99'],
  ['2026-09-29', '-11.49'],
  ['2026-08-29', '-12.99'],
  ['2026-07-29', '-10.99'],
  ['2026-06-29', '-9.99'],
]);
const ONE_OFF = payments(MERCHANT, 'ENTERTAINMENT', [['2026-08-15', '-54.00']]);

async function tag(page: Page, transactionId: string) {
  const headers = APP_ORIGIN_HEADERS;
  const created = await page.request.post(`${API_URL}/tags`, {
    data: {name: 'Example trip', color: 'blue'} satisfies TagSaveRequest,
    headers,
  });
  const {id} = (await created.json()) as Tag;
  const data = {tagIds: [id]} satisfies BankTransactionTagsUpdate;
  await page.request.put(`${API_URL}/bank-transactions/${transactionId}/tags`, {data, headers});
}

async function countMerchantAs(page: Page, transactionId: string, count: number) {
  const {merchantGroupId} = (await (
    await page.request.get(`${API_URL}/bank-transactions/${transactionId}`)
  ).json()) as BankTransaction;
  const url = `${API_URL}/merchants/${merchantGroupId}`;
  const merchant = (await (await page.request.get(url)).json()) as MerchantGroup;
  await mockApi<MerchantGroup>(page, url, {...merchant, count});
}

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
});

for (const {what, transaction, value, reason} of [
  {
    what: 'suggested by AI',
    transaction: {category: 'GROCERIES', categorySource: 'AI'},
    value: 'Groceries',
    reason: ['Suggested by AI'],
  },
  {
    what: 'taken from earlier choices',
    transaction: {category: 'GROCERIES', categorySource: 'HISTORY'},
    value: 'Groceries',
    reason: ['From your history'],
  },
  {
    what: 'whose latest check failed',
    transaction: {category: 'GROCERIES', categoryStatus: 'FAILED', categorySource: 'AI'},
    value: 'Groceries',
    reason: ["Couldn't be categorized. Choose a category."],
  },
  {
    what: 'missing because categorizing failed',
    transaction: {category: null, categoryStatus: 'FAILED'},
    value: 'Choose a category',
    reason: ["Couldn't be categorized. Choose a category."],
  },
  {
    what: 'waiting for the AI allowance',
    transaction: {category: null, categoryStatus: 'PENDING', categoryWaitingUntil: '2026-12-03'},
    value: 'Waiting until 3 Dec',
    reason: ['Will be categorized from 3 Dec.'],
  },
  {
    what: 'kept while AI categorization is off',
    transaction: {category: 'GROCERIES', categoryStatus: 'SKIPPED', categorySource: 'AI'},
    value: 'Groceries',
    reason: ['Suggested by AI'],
  },
  {
    what: 'missing because AI categorization is off',
    transaction: {category: null, categoryStatus: 'SKIPPED'},
    value: 'Choose a category',
    reason: [],
  },
  {
    what: 'chosen by hand',
    transaction: {category: 'GROCERIES', categorySource: 'MANUAL'},
    value: 'Groceries',
    reason: [],
  },
] satisfies {
  what: string;
  transaction: Partial<TestBankTransactionInput>;
  value: string;
  reason: string[];
}[])
  test(`a category ${what} shows as "${value}" in the details, and the page behind it says ${reason.join() || 'nothing more'}`, async ({
    page,
    bankData,
  }) => {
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
    const details = transactionDetails(page);
    await expect(details.category).toHaveText(`Category${value}`);
    await details.category.click();
    await expect(details.findCategory).toBeVisible();
    await expect(details.categoryReason).toHaveText(reason);
    await expect(details.findCategory).toHaveAccessibleDescription(reason.join());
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
    await expect(details.series).toContainText(/Monthly\s· Next expected \d+ Nov 2026/);
    await expect(details.aroundRows).toHaveText([
      /^29 Sep.*€1\.50 less than before-€11\.49$/,
      /^29 Aug.*This one\s· €2\.00 more than before-€12\.99$/,
      /^29 Jul.*€1\.00 more than before-€10\.99$/,
    ]);
    await expect(details.allAround).toHaveText('All 5 payments');
    await expect(details.merchant).toContainText('6 transactions');
    await details.aroundRows.first().click();
    await expect(page).toHaveURL(new RegExp(`open=transaction.${ids[1]}`));
    await expect(details.amount).toHaveText('-€11.49');
    await expect(details.step).toBeFocused();
    await expect(details.title).toBeInViewport();
  });

test('an ended recurring payment says so in the details of its payment, and its row opens it in Upcoming', async ({
  page,
  bankData,
}) => {
  const later = '2027-03-15';
  await page.clock.setFixedTime(new Date(`${later}T12:00:00+01:00`));
  const {bankAccounts} = await bankData(fetchedThrough(later, SERIES));
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.series).toContainText('Monthly · Ended');
  await expect(details.aroundRows).toHaveCount(3);
  await details.series.click();
  await expect(page).toHaveURL(/\/upcoming\?series=[0-9a-f]{32}$/);
});

test('a one-off shows its merchant’s payments around it without comparing them, counts at least the ones loaded, and All payments lists them', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, [...SERIES, ...ONE_OFF]));
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[5]}`);
  const details = transactionDetails(page);
  await expect(details.series).toHaveCount(0);
  await expect(details.aroundRows).toHaveText([
    /^29 Aug.*-€12\.99$/,
    /^15 Aug.*This one.*-€54\.00$/,
    /^29 Jul.*-€10\.99$/,
  ]);
  await expect(details.around).not.toContainText('than before');
  await tag(page, bankAccounts[0].transactionIds[3]);
  await countMerchantAs(page, bankAccounts[0].transactionIds[5], 1);
  await page.reload();
  await expect(details.aroundRows).toHaveCount(3);
  const tagged = details.aroundRows.last();
  const [sign, date] = ['[data-sign="tags"]', '[data-title-text]'].map((part) =>
    tagged.locator(part),
  );
  expect((await boxOf(sign)).x).toBe((await boxOf(date)).x);
  await expect(details.allAround).toHaveText('All 6 transactions');
  await expect(details.merchant).toContainText(`${MERCHANT} · 6 transactions`);
  await atTextSize(page, 200, async () => {
    for (const width of [250, 290, 330, 370]) {
      await page.setViewportSize({width, height: 844});
      expect(await linesOf(details.merchant)).not.toContain('transactions');
    }
  });
  await details.allAround.click();
  await expect(page).toHaveURL(/[?&]merchantGroup=/);
});

test('income that repeats is called recurring income, among the transactions around it and once opened in Upcoming', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(
    fetchedThrough(
      TODAY,
      payments(MERCHANT, 'INCOME', [
        ['2026-10-29', '900.00'],
        ['2026-09-29', '900.00'],
        ['2026-08-29', '900.00'],
      ]),
    ),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await expect(details.series).toContainText(/^Recurring income.*Next expected \d+ Nov 2026/);
  await expect(details.around).toHaveAccessibleName('Transactions around this one');
  await expect(details.aroundRows.first()).toContainText('This one');
  await details.series.click();
  await expect(page).toHaveURL(/\/upcoming\?series=/);
  await expect(detail(page)).toHaveAccessibleName('Recurring income');
});

for (const {what, amount, first, title} of [
  {
    what: 'payment to a merchant',
    amount: '-54.00',
    first: `First payment to ${MERCHANT}. Later ones will show up here.`,
    title: 'Payments around this one',
  },
  {
    what: 'income from a merchant',
    amount: '54.00',
    first: `First transaction from ${MERCHANT}. Later ones will show up here.`,
    title: 'Transactions around this one',
  },
])
  test(`the only ${what} says it is the first`, async ({page, bankData}) => {
    const {bankAccounts} = await bankData(
      fetchedThrough(TODAY, payments(MERCHANT, 'ENTERTAINMENT', [['2026-08-15', amount]])),
    );
    await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
    const details = transactionDetails(page);
    await expect(details.around).toContainText(first);
    await expect(details.around).toHaveAccessibleName(title);
    await expect(details.allAround).toHaveCount(0);
  });

test('six payments to a merchant on one day: the last one listed shows with two others, and the link to them counts them all', async ({
  page,
  bankData,
}) => {
  await bankData(
    fetchedThrough(
      TODAY,
      payments(
        MERCHANT,
        'ENTERTAINMENT',
        Array.from({length: 6}, (_, index) => ['2026-08-15', `-${index + 1}.00`]),
      ),
    ),
  );
  const listed = await page.request.get(`${API_URL}/bank-transactions?pagination[pageSize]=50`);
  const {transactions} = (await listed.json()) as BankTransactionsResponse;
  await page.goto(`/transactions?transactionId=${transactions[5].id}`);
  const details = transactionDetails(page);
  await expect(details.aroundRows).toHaveCount(3);
  await expect(details.aroundRows.last()).toContainText('This one');
  await expect(details.allAround).toHaveText('All 6 transactions');
});

test('a payment whose merchant has another one without a date is not called the first', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, ONE_OFF));
  const id = bankAccounts[0].transactionIds[0];
  await countMerchantAs(page, id, 2);
  await page.goto(`/transactions?transactionId=${id}`);
  const details = transactionDetails(page);
  await expect(details.allAround).toHaveText('All 2 transactions');
  await expect(details.aroundRows).toHaveCount(1);
  await expect(details.around).not.toContainText('First payment');
});

for (const {side, bound} of [
  {side: 'before', bound: 'to'},
  {side: 'after', bound: 'from'},
])
  test(`when the payments ${side} one can’t be loaded, its section says so in the room it takes, and Try again brings them`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1280, height: 1600});
    await setTextSize(page, '150%');
    const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES));
    let failing = true;
    await rateLimited(
      page,
      (url) =>
        url.searchParams.has('filter[recurringSeriesKey]') &&
        url.searchParams.has(`filter[date][${bound}]`),
      {when: () => failing},
    );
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

test('recurring details and a merchant that can’t be loaded each say so in the room of their row, on 320 px at 150% text, and Try again brings them, every row after its sign', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES));
  let failing = true;
  const when = () => failing;
  const {root, series, merchant, bankDetails} = transactionDetails(page);
  await page.setViewportSize({width: 320, height: 1200});
  await setTextSize(page, '150%');
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  await expect(series).toBeVisible();
  await rateLimited(page, /\/bank-transactions\/[^/]+\/recurring/, {when});
  await rateLimited(page, ONE_MERCHANT, {when});
  await page.reload();
  await expect(root.getByText("Couldn't load this recurring payment")).toBeVisible();
  await expect(root.getByText("Couldn't load this merchant")).toBeVisible();
  const signs = root.locator('[data-row-icon]').filter({visible: true});
  const expectLinedUp = async (...words: Locator[]) => {
    await expect(signs).toHaveCount(words.length);
    const signsAt = await Promise.all((await signs.all()).map(boxOf));
    const wordsAt = await Promise.all(words.map(boxOf));
    expect(new Set(signsAt.map(({x}) => Math.round(x))).size, 'signs').toBe(1);
    expect(new Set(wordsAt.map(({x}) => Math.round(x))).size, 'words').toBe(1);
    expect(wordsAt[0].x).toBeGreaterThan(signsAt[0].x + signsAt[0].width);
  };
  const folded = bankDetails.getByText('Bank details');
  await expectLinedUp(...(await root.getByRole('alert').all()), folded);
  const failed = await boxOf(bankDetails);
  failing = false;
  const again = root.getByRole('button', {name: 'Try again'});
  await again.first().click();
  await expect(series).toBeVisible();
  await again.last().click();
  await expect(merchant).toContainText(MERCHANT);
  await expectLinedUp(
    series.getByText('Recurring payment'),
    merchant.getByText('Merchant', {exact: true}),
    folded,
  );
  expect(layoutShifts(failed, await boxOf(bankDetails))).toEqual([]);
  const release = await holdRequests(page, ONE_MERCHANT);
  try {
    await page.reload();
    await expect(root.getByRole('status', {name: 'Loading merchant'})).toBeVisible();
    await expect(series).toBeVisible();
    await animationsSettled(root);
    await expect(signs).toHaveCount(3);
    const loading = await boxOf(bankDetails);
    release();
    await expect(merchant).toContainText(MERCHANT);
    expect(layoutShifts(loading, await boxOf(bankDetails))).toEqual([]);
  } finally {
    release();
  }
});

test('offline, the payments around one say that they need a connection, and come once Wisp is back online', async ({
  page,
  context,
  bankData,
}) => {
  const {bankAccounts} = await bankData(fetchedThrough(TODAY, SERIES));
  await page.request.get(`${API_URL}/recurring-series?asOf=${TODAY}`);
  await page.goto('/transactions');
  const {open} = transactionRow(page, MERCHANT);
  await expect(open.first()).toBeVisible();
  await context.setOffline(true);
  await open.first().click();
  const {around, aroundRows, amount} = transactionDetails(page);
  await expect(amount).toHaveText('-€12.99');
  await expect(around.getByRole('heading', {name: "You're offline"})).toBeVisible();
  await expect(around.getByRole('status', {name: 'Loading payments'})).toHaveCount(0);
  await context.setOffline(false);
  await expect(aroundRows).toHaveCount(3);
  await expect(page).toHaveURL(new RegExp(bankAccounts[0].transactionIds[0]));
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

test('on a phone, ticking the one similar transaction of another category shows under it what its month becomes, and moves nothing', async ({
  page,
  bankData,
}) => {
  const name = 'Example Market';
  await page.setViewportSize({width: 390, height: 844});
  const {bankAccounts} = await bankData(
    fetchedThrough(TODAY, [
      ...payments(name, 'SERVICES', [['2026-11-02', '-10.00']]),
      ...payments(name, 'GROCERIES', [['2026-11-01', '-1200.00']]),
      ...payments('Example Shop', 'GROCERIES', [['2026-11-01', '-50.00']]),
    ]),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await chooseCategory(page, 'Eating out');
  const other = details.similar.getByRole('checkbox', {name: /€1,200\.00/});
  const total = details.similar.getByText('€1,250.00');
  await expect(details.effect).toContainText('Services€10.00 becomes €0.00');
  await expect(details.effect).toContainText('Eating out€0.00 becomes €10.00');
  await animationsSettled(details.root);
  await expect(other).toHaveAccessibleName(/€1,250\.00 in November$/);
  const places = async () => {
    const {x, y} = await boxOf(total);
    return [{x, y}, ...(await Promise.all([other, details.update, details.effect].map(boxOf)))];
  };
  const before = await places();
  await other.click();
  await expect(other).toHaveAccessibleName(/€1,250\.00 becomes €50\.00 in November$/);
  await expect(details.effect).toContainText('Eating out€0.00 becomes €1,210.00');
  expect(layoutShifts(before, await places())).toEqual([]);
  await other.click();
  await expect(details.effect).toContainText('Eating out€0.00 becomes €10.00');
  expect(layoutShifts(before, await places())).toEqual([]);
});

test('at 320px and 150% text, a review of seven categories shows every large amount whole, and a tick moves nothing', async ({
  page,
  bankData,
}) => {
  const name = 'Example Market';
  await page.setViewportSize({width: 320, height: 844});
  await setTextSize(page, '150%');
  const others = [
    'GROCERIES',
    'SHOPPING',
    'ENTERTAINMENT',
    'TRAVEL',
    'HOUSING_AND_UTILITIES',
    'TRANSPORTATION',
  ] as const;
  const {bankAccounts} = await bankData(
    fetchedThrough(TODAY, [
      ...payments(name, 'SERVICES', [['2026-10-28', '-1234567.89']]),
      ...others.flatMap((category, index) =>
        payments(name, category, [
          [`2026-10-2${index}`, '-1234567.89'],
          [`2026-10-1${index}`, '-12.00'],
        ]),
      ),
      ...payments('Example Shop', 'TRANSPORTATION', [['2026-10-09', '-50.00']]),
    ]),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await chooseCategory(page, 'Eating out');
  await expect(details.effect).toContainText('Services€1,234,567.89 becomes €0.00');
  await expect(details.effect).toContainText('Eating out€0.00 becomes €1,234,567.89');
  await animationsSettled(details.root);
  await expectTextInside(details.effect);
  await expect(details.effect).not.toContainText('Transportation');
  const all = details.similar.getByRole('checkbox', {name: 'All 2 in Transportation'});
  await expect(all).toHaveAccessibleName(/€1,234,629\.89 in October$/);
  await expectTextInside(details.similar);
  const places = () => Promise.all([all, details.update, details.effect].map(boxOf));
  // Playwright: a click first scrolls its target clear of the scroll padding, which a mouse doesn't.
  await all.click({trial: true});
  const before = await places();
  await all.click();
  await expect(all).toHaveAccessibleName(/€1,234,629\.89 becomes €50\.00 in October$/);
  await expectTextInside(details.effect);
  await expectTextInside(details.similar);
  expect(layoutShifts(before, await places())).toEqual([]);
  await all.click();
  await expect(all).toHaveAccessibleName(/€1,234,629\.89 in October$/);
  expect(layoutShifts(before, await places())).toEqual([]);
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
      ...payments(name, 'NEEDS_REVIEW', [['2026-10-11', '-15.00']]),
      ...payments(name, 'SHOPPING', [['2026-10-10', '-16.00']], {
        category: null,
        categoryStatus: 'FAILED',
      }),
    ]),
  );
  await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
  const details = transactionDetails(page);
  await chooseCategory(page, 'Eating out');
  const boxes = details.similar.getByRole('checkbox');
  await expect(boxes).toHaveCount(8);
  await expect(details.similar.getByRole('checkbox', {name: 'All 2 uncategorized'})).toBeVisible();
  const all = details.similar.getByRole('checkbox', {name: 'All 3 in Groceries'});
  await expect(boxes.and(page.getByRole('checkbox', {checked: true}))).toHaveCount(0);
  await expect(details.effect).toBeVisible();
  await animationsSettled(details.root);
  const place = await boxOf(all);
  await all.click();
  await expect(details.update).toHaveAccessibleName('Update 4 transactions');
  await expect(all).toHaveAccessibleName(/€36\.00 becomes €0\.00 in October$/);
  expect(layoutShifts(place, await boxOf(all))).toEqual([]);
  await boxes.nth(1).click();
  await expect(all).not.toBeChecked();
  await expect(details.update).toHaveAccessibleName('Update 3 transactions');
  await all.click();
  await details.update.click();
  await expect(details.category).toContainText('Eating out');
  await details.merchant.click();
  await expect(merchantDetails(details.root).rows.filter({hasText: 'Eating out'})).toHaveCount(4);
});
