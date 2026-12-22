import type {Locator, Page} from '@playwright/test';
import type {
  BankTransaction,
  BankTransactionCategoryImpact,
  BankTransactionOwnTransferUpdate,
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  rowParts,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {
  aiReply,
  errorReply,
  fulfillJson,
  holdRequests,
  loseConnection,
  rateLimited,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf, layoutShifts, scrollUnderFinger} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {recordSavedCategoryWrites} from '../../utils/transaction-category';
import {chooseCategory} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

type Details = ReturnType<typeof transactionDetails>;
type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const NOW = new Date('2026-12-10T12:00:00.000Z');
const BAKERY = 'Example Bakery';

const payment = (
  bookingDate: string,
  amount: string,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  description: BAKERY,
  counterpartyName: BAKERY,
  category: null,
  categoryStatus: 'FAILED',
  ...overrides,
});

async function bakery(page: Page, bankData: BankData, second: Partial<TestBankTransactionInput>) {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-12-10',
        transactions: [
          payment('2026-12-02', '-12.40'),
          payment('2026-12-05', '-8.10', second),
          payment('2026-12-08', '-6.30'),
          payment('2026-12-09', '-48.00', {
            description: 'Example Hardware',
            counterpartyName: 'Example Hardware',
          }),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  return bankAccounts[0].transactionIds;
}

const row = (page: Page, amount: string) =>
  rowParts(transactionList(page).rows.filter({hasText: amount}));

async function openFirst(
  page: Page,
  bankData: BankData,
  second: Partial<TestBankTransactionInput> = {},
) {
  const ids = await bakery(page, bankData, second);
  const writes = recordSavedCategoryWrites(page);
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await expect(details.amount).toHaveText('-€12.40');
  return {ids, writes, details};
}

async function reviewWithSecondTicked(
  page: Page,
  bankData: BankData,
  second: Partial<TestBankTransactionInput> = {},
) {
  const opened = await openFirst(page, bankData, second);
  await chooseCategory(page, 'Groceries');
  await opened.details.similar.getByRole('checkbox', {name: /-€8\.10/}).click();
  return opened;
}

async function stored(page: Page, ids: string[]) {
  return Promise.all(
    ids.map(async (id) => {
      const response = await page.request.get(`${API_URL}/bank-transactions/${id}`);
      const {category, categorySource} = (await response.json()) as BankTransaction;
      return {category, source: categorySource};
    }),
  );
}

const MANUAL = {category: 'GROCERIES', source: 'MANUAL'};
const FOLLOWED = {category: 'GROCERIES', source: 'HISTORY'};
const UNCATEGORIZED = {category: null, source: null};
const UNDO_URL = '**/bank-transactions/undo/*';
const correctionUrl = (id: string) => `**/bank-transactions/${id}/category`;
const impactUrl = (id: string) => `**/bank-transactions/${id}/category-impact?*`;

async function tabTo(target: Locator, limit = 30) {
  for (let step = 0; step < limit; step++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press('Tab');
  }
}

for (const {name, viewport} of [
  {name: 'phone', viewport: {width: 390, height: 844}},
  {name: 'desktop', viewport: {width: 1280, height: 900}},
]) {
  test.describe(`on a ${name}`, () => {
    test.use({viewport});

    test('a correction previews what moves, then changes the transaction and the similar one ticked', async ({
      page,
      bankData,
    }) => {
      const {ids, writes, details} = await openFirst(page, bankData);
      const [first, second, third] = ids;
      await chooseCategory(page, 'Groceries');
      await expect(details.similar).toHaveAccessibleName('2 similar transactions');
      await expect(details.similar.getByRole('checkbox', {checked: false})).toHaveCount(2);
      await expect(details.update).toHaveAccessibleName('Update 1 transaction');
      await expect(details.effect).toHaveAccessibleName('December 2026 · All visible accounts');
      for (const heading of [details.similar, details.effect])
        await expect(heading.getByRole('heading')).toHaveCSS('font-family', /^"?Geist/);
      await expect(details.effect).toContainText(
        'Uncategorized€74.80 becomes €62.40Groceries€0.00 becomes €12.40',
      );
      await details.similar.getByRole('checkbox', {name: /-€8\.10/}).click();
      await expect(details.effect).toContainText(
        'Uncategorized€74.80 becomes €54.30Groceries€0.00 becomes €20.50',
      );
      expect(writes).toEqual([]);
      const release = await holdRequests(page, /\/bank-transactions\?/);
      try {
        await details.button('Update 2 transactions').click();
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
        await expect(details.category).toHaveText('2 updatedGroceries');
        await expect(details.root.getByRole('status')).toHaveText('2 transactions updated');
        await expect(details.undo).toBeVisible();
      } finally {
        release();
      }
      expect(writes).toEqual([{id: first, category: 'GROCERIES', applyToTransactionIds: [second]}]);
      expect(await stored(page, [first, second, third])).toEqual([MANUAL, FOLLOWED, UNCATEGORIZED]);
      await details.close.click();
      await expect(row(page, '-€8.10').line).toContainText('Groceries');
      await expect(row(page, '-€6.30').line).toContainText('Uncategorized');
    });

    test('Undo puts back every transaction a correction changed', async ({page, bankData}) => {
      const {ids, details} = await reviewWithSecondTicked(page, bankData);
      await details.button('Update 2 transactions').click();
      await expect(details.category).toHaveText('CategoryGroceries');
      const value = details.category.getByText('Groceries');
      const places = () => Promise.all([value, details.category, details.tags].map(boxOf));
      const before = await places();
      const release = await holdRequests(page, UNDO_URL);
      try {
        await details.undo.click();
        await expect(details.category).toHaveAttribute('aria-disabled', 'true');
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        release();
      }
      await expect(details.root.getByRole('status')).toHaveText('Change undone');
      await expect(details.category).toHaveText('UndoneChoose category');
      await expect(details.undo).toBeHidden();
      expect(await stored(page, ids.slice(0, 3))).toEqual([
        UNCATEGORIZED,
        UNCATEGORIZED,
        UNCATEGORIZED,
      ]);
    });
  });
}

test('a correction made while Undo is still reading the transaction back stays', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  const release = await holdRequests(page, `**/bank-transactions/${ids[0]}`, {serverFirst: true});
  const readBack = page.waitForResponse((response) =>
    response.url().endsWith(`/bank-transactions/${ids[0]}`),
  );
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') sent.push(request.url());
  });
  try {
    await details.undo.click();
    await expect(details.root.getByRole('status')).toHaveText('Change undone');
    await expect.poll(() => release.held.length).toBe(1);
    await chooseCategory(page, 'Eating out');
    await details.update.click();
    await expect(details.button(/Saving…/)).toHaveAttribute('aria-busy', 'true');
    expect(await stored(page, ids.slice(0, 1))).toEqual([UNCATEGORIZED]);
    expect(sent).toEqual([]);
  } finally {
    release();
  }
  await (await readBack).finished();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 2))).toEqual([
    {category: 'EATING_OUT', source: 'MANUAL'},
    UNCATEGORIZED,
  ]);
  expect(await details.category.textContent()).toContain('Eating out');
});

test('an unfinished correction survives crossing 1000 px both ways and turning the phone, and nothing is written before it is confirmed', async ({
  page,
  bankData,
}) => {
  const {ids, writes, details} = await openFirst(page, bankData);
  await chooseCategory(page, 'Groceries');
  await details.similar.getByRole('checkbox', {name: /-€6\.30/}).click();
  for (const size of [
    {width: 390, height: 844},
    {width: 844, height: 390},
    {width: 1280, height: 900},
    {width: 390, height: 844},
  ]) {
    await page.setViewportSize(size);
    await expect(details.step).toHaveText('Review changes');
    await expect(details.similar.getByRole('checkbox', {checked: true})).toHaveAccessibleName(
      /-€6\.30/,
    );
  }
  expect(writes).toEqual([]);

  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 3))).toEqual([MANUAL, UNCATEGORIZED, FOLLOWED]);
});

test('a correction works by keyboard alone, and closing it gives focus back to its row', async ({
  page,
  bankData,
}) => {
  await bakery(page, bankData, {});
  await page.goto('/transactions?search=bakery');
  const details = transactionDetails(page);
  const opened = row(page, '-€8.10').open;
  await opened.focus();
  await page.keyboard.press('Enter');
  await expect(details.heading(BAKERY)).toBeVisible();
  await tabTo(details.category);
  await page.keyboard.press('Enter');
  await tabTo(details.findCategory);
  await page.keyboard.type('groc');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(details.step).toHaveText('Review changes');
  await tabTo(details.similar.getByRole('checkbox', {name: /-€6\.30/}));
  await page.keyboard.press('Space');
  await tabTo(details.button('Update 2 transactions'));
  await page.keyboard.press('Enter');
  await expect(details.undo).toBeVisible();
  await details.undo.focus();
  await page.keyboard.press('Enter');
  await expect(details.undo).toBeHidden();
  await expect(details.step).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(opened).toBeFocused();
});

test('a transaction opened by link and corrected out of the filtered list stays open with Undo, and closing it lands on the next row', async ({
  page,
  bankData,
}) => {
  const groceries = {
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categorySource: 'AI',
  } as const;
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          payment('2026-12-08', '-6.30', groceries),
          payment('2026-12-05', '-8.10', groceries),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  const filter = encodeURIComponent(JSON.stringify(['GROCERIES']));
  await page.goto(
    `/transactions?categories=${filter}&transactionId=${bankAccounts[0].transactionIds[0]}`,
  );
  const {rows} = transactionList(page);
  const details = transactionDetails(page);
  await expect(rows).toHaveCount(2);
  await chooseCategory(page, 'Eating out');
  await details.button('Update 1 transaction').click();
  await expect(rows).toHaveCount(1);
  await expect(details.category).toContainText('Eating out');
  await expect(details.undo).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(row(page, '-€8.10').open).toBeFocused();
});

test('while a correction is saving, reopening its transaction from another one shows it saving until it lands', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  const release = await holdRequests(page, correctionUrl(ids[0]));
  const update = details.button(/Saving…|Update 1 transaction/);
  try {
    await details.button('Update 2 transactions').click();
    await row(page, '-€8.10').open.click();
    await expect(details.amount).toHaveText('-€8.10');
    await row(page, '-€12.40').open.click();
    await expect(details.amount).toHaveText('-€12.40');
    await chooseCategory(page, 'Eating out');
    await expect(update).toHaveAttribute('aria-busy', 'true');
  } finally {
    release();
  }
  await expect(update).not.toHaveAttribute('aria-busy');
  expect(await stored(page, ids.slice(0, 1))).toEqual([MANUAL]);
});

test('a refused correction keeps the draft, says once that nothing changed, and saves on Try again', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await errorReply(page, correctionUrl(ids[0]), {
    status: 422,
    body: {statusCode: 422, message: 'Unprocessable Entity'},
    times: 1,
  });
  await animationsSettled(details.root);
  const place = await boxOf(details.button('Update 2 transactions'));
  await details.button('Update 2 transactions').click();
  await expect(details.root.getByRole('alert')).toHaveText(
    "Couldn't save the change. Nothing was changed.",
  );
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await expect(details.step).toHaveText('Review changes');
  await expect(details.similar.getByRole('checkbox', {name: /-€8\.10/})).toBeChecked();
  expect(await stored(page, ids.slice(0, 2))).toEqual([UNCATEGORIZED, UNCATEGORIZED]);

  const retry = details.button("Couldn't save · Try again");
  expect(layoutShifts(place, await boxOf(retry))).toEqual([]);
  await retry.click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);
});

test('when the connection drops before a correction arrives, Wisp says nothing was changed and keeps the draft', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await loseConnection(page, correctionUrl(ids[0]));
  await details.button('Update 2 transactions').click();
  await expect(details.root.getByRole('alert')).toHaveText(
    "Couldn't save the change. Nothing was changed.",
  );
  await expect(details.similar.getByRole('checkbox', {name: /-€8\.10/})).toBeChecked();
});

test('when only the answer to a correction is lost, Wisp finds it saved', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  const release = await holdRequests(page, correctionUrl(ids[0]), {
    serverFirst: true,
    then: (route) => route.abort('internetdisconnected'),
  });
  try {
    await details.button('Update 2 transactions').click();
    await expect.poll(() => release.held.length).toBe(1);
  } finally {
    release();
  }
  await expect(details.step).toHaveText('Transaction');
  await expect(details.category).toContainText('Groceries');
  expect(await stored(page, ids.slice(0, 1))).toEqual([MANUAL]);
});

test('when checking on a lost correction fails too, Wisp keeps offering to check until it finds it saved', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  let failing = true;
  await loseConnection(page, `**/bank-transactions/${ids[0]}`, {when: () => failing});
  const release = await holdRequests(page, correctionUrl(ids[0]), {
    serverFirst: true,
    then: (route) => route.abort('internetdisconnected'),
  });
  const alert = details.root.getByRole('alert');
  const unknown = "Can't reach Wisp to check whether the change was saved.";
  const reconnect = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const check = details.button("Couldn't confirm · Check again");
  try {
    await details.button('Update 2 transactions').click();
    await expect.poll(() => release.held.length).toBe(1);
  } finally {
    release();
  }
  await expect(alert).toHaveText(unknown);
  await expect(details.button('Connect to the internet to check')).toBeDisabled();
  await reconnect();
  await check.click();
  await expect(details.button('Connect to the internet to check')).toBeDisabled();
  await expect(alert).toHaveText(unknown);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  failing = false;
  await reconnect();
  await check.click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.category).toContainText('Groceries');
  expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);
});

test('Undo leaves alone a transaction changed since, and says so', async ({page, bankData}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await page.request.patch(`${API_URL}/bank-transactions/${ids[1]}/own-transfer`, {
    headers: APP_ORIGIN_HEADERS,
    data: {override: 'MARKED'} satisfies BankTransactionOwnTransferUpdate,
  });
  await details.undo.click();
  await expect(details.root.getByRole('status')).toHaveText(
    'Change undone. 1 transaction was left alone because it changed since.',
  );
  await expect(details.category).toContainText('Choose category');
  await expect(details.undo).toBeHidden();
});

test("Undo that failed can be tried again, and one whose hour has passed says it can't be undone any more", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.category).toHaveText('CategoryGroceries');
  await animationsSettled(details.root);
  const place = await boxOf(details.undo);
  await errorReply(page, UNDO_URL, {
    status: 410,
    body: {statusCode: 410, code: 'undo_expired', message: 'Gone'},
  });
  await errorReply(page, UNDO_URL, {
    body: {statusCode: 500, message: 'Internal server error'},
    times: 1,
  });
  await details.undo.click();
  await expect(details.root.getByText("Couldn't undo", {exact: true})).toBeVisible();
  await expect(details.root.getByRole('status')).toHaveText("Couldn't undo the change.");
  expect(layoutShifts(place, await boxOf(details.undo))).toEqual([]);

  await details.undo.click();
  await expect(details.root.getByRole('status')).toHaveText(
    "This change can't be undone any more.",
  );
  await expect(details.undo).toBeHidden();
  await expect(details.category).toContainText('Groceries');
  expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);
});

for (const {name, url, press, message} of [
  {
    name: 'a correction',
    url: '**/bank-transactions/*/category',
    press: ({button}: Details) => button('Update 2 transactions').click(),
    message: "Couldn't save the change. Nothing was changed.",
  },
  {
    name: 'an Undo',
    url: UNDO_URL,
    press: async ({button, undo}: Details) => {
      await button('Update 2 transactions').click();
      await undo.click();
    },
    message: "Couldn't undo the change.",
  },
])
  test(`${name} refused after its details closed says so once, naming the transaction`, async ({
    page,
    bankData,
  }) => {
    const {details} = await reviewWithSecondTicked(page, bankData);
    const release = await holdRequests(page, url, {then: (route) => route.fulfill({status: 422})});
    try {
      await press(details);
      await expect.poll(() => release.held.length).toBe(1);
      await details.close.click();
      await expect(details.root).toBeHidden();
    } finally {
      release();
    }
    await expect(toasts(page)).toHaveText(`${message}${BAKERY}`);
  });

const NOT_REFRESHED = "Saved. Couldn't refresh the rest of your transactions.";

test('a saved correction shows as saved even when refreshing the list fails, and Try again refreshes it', async ({
  page,
  bankData,
}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  let failing = true;
  await rateLimited(page, /\/bank-transactions\?/, {when: () => failing});
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await expect(details.category).toContainText('Groceries');
  await expect(details.root.getByText(NOT_REFRESHED)).toBeVisible();
  await expect(row(page, '-€8.10').line).toHaveText('Uncategorized');

  failing = false;
  await details.button('Try again').click();
  await expect(details.root.getByText(NOT_REFRESHED)).toBeHidden();
  await expect(row(page, '-€8.10').line).toHaveText('Groceries');
});

test('a corrected transaction opened again offers no Undo', async ({page, bankData}) => {
  const {details} = await reviewWithSecondTicked(page, bankData);
  await details.button('Update 2 transactions').click();
  await expect(details.undo).toBeVisible();
  await details.close.click();
  await row(page, '-€12.40').open.click();
  await expect(details.category).toHaveText('CategoryGroceries');
  await expect(details.undo).toHaveCount(0);
});

for (const {reason, second} of [
  {reason: 'is left out of totals', second: {leftOutOfTotals: true}},
  {reason: 'is dated after today', second: {bookingDate: '2026-12-20'}},
])
  test(`a ticked similar transaction that ${reason} moves no spending in the preview`, async ({
    page,
    bankData,
  }) => {
    const {details} = await reviewWithSecondTicked(page, bankData, second);
    await expect(details.button('Update 2 transactions')).toBeVisible();
    await expect(details.effect).toContainText(
      'Uncategorized€66.70 becomes €54.30Groceries€0.00 becomes €12.40',
    );
  });

for (const {when, bookingDate} of [
  {when: 'later this month', bookingDate: '2026-12-20'},
  {when: 'next month', bookingDate: '2027-01-05'},
])
  test(`a correction to a transaction dated ${when} asks for no days after today and shows no effect on spending`, async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {bookingDate});
    await page.goto('/transactions');
    await row(page, '-€8.10').open.click();
    const details = transactionDetails(page);
    await expect(details.amount).toHaveText('-€8.10');
    const asked: (string | null)[] = [];
    page.on('request', (request) => {
      const {pathname, searchParams} = new URL(request.url());
      if (pathname.endsWith('/breakdown')) asked.push(searchParams.get('from'));
    });
    await chooseCategory(page, 'Groceries');
    await expect(details.update).toBeVisible();
    await expect(details.effect).toHaveCount(0);
    expect(asked.filter((from) => from && from > '2026-12-10')).toEqual([]);
  });

test("Update is ready while the month's spending loads, and stays in place when the preview arrives", async ({
  page,
  bankData,
}) => {
  const {details} = await openFirst(page, bankData);
  const release = await holdRequests(page, '**/bank-transactions/breakdown?*');
  try {
    await chooseCategory(page, 'Groceries');
    await expect(details.update).toBeEnabled();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(details.effect).toHaveCount(0);
    const place = await boxOf(details.update);
    release();
    await expect(details.effect).toBeVisible();
    expect(layoutShifts(place, await boxOf(details.update))).toEqual([]);
  } finally {
    release();
  }
});

test("when the month's spending can't load, a correction says so and still saves", async ({
  page,
  bankData,
}) => {
  const {ids, details} = await openFirst(page, bankData);
  await rateLimited(page, '**/bank-transactions/breakdown?*');
  await chooseCategory(page, 'Groceries');
  await expect(
    details.root.getByText("Couldn't load this month's spending, so its effect isn't shown."),
  ).toBeVisible();
  await expect(details.effect).toHaveCount(0);
  await details.update.click();
  await expect(details.undo).toBeVisible();
  expect(await stored(page, ids.slice(0, 1))).toEqual([MANUAL]);
});

test('until the similar transactions load, a correction offers Try again and saves nothing', async ({
  page,
  bankData,
}) => {
  const {ids, writes, details} = await openFirst(page, bankData);
  let failing = true;
  await errorReply(page, impactUrl(ids[0]), {
    body: {statusCode: 500, message: 'Internal server error'},
    when: () => failing,
  });
  await chooseCategory(page, 'Groceries');
  await expect(details.root.getByText("Couldn't find similar transactions")).toBeVisible();
  await expect(details.update).toHaveCount(0);
  expect(writes).toEqual([]);

  failing = false;
  await details.button('Try again').click();
  await expect(details.similar).toHaveAccessibleName('2 similar transactions');
  await expect(details.update).toHaveAccessibleName('Update 1 transaction');
});

test('a correction that sends similar transactions back to automatic categorization says so, and names how many are shown', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await openFirst(page, bankData);
  // apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
  await aiReply(page, impactUrl(ids[0]), (route) =>
    fulfillJson<BankTransactionCategoryImpact>(route, {
      action: 'RECHECK',
      category: null,
      total: 640,
      transactions: ids.slice(1, 3).map((id, index) => ({
        id,
        transactionDate: null,
        bookingDate: '2026-12-05',
        displayDescription: BAKERY,
        amount: `-${index + 5}.00000000`,
        currency: 'EUR',
        category: 'GROCERIES',
        categoryStatus: 'COMPLETED',
        categorySource: 'HISTORY',
        leftOutOfTotals: false,
      })),
    }),
  );
  await chooseCategory(page, 'Eating out');
  await expect(details.similar).toContainText('Tick the ones to categorize again automatically.');
  await expect(details.root.getByText('Showing the newest 2 of 640.')).toBeVisible();
});

function recordMerchantPages(page: Page) {
  const pages: Promise<string[]>[] = [];
  page.on('response', (response) => {
    if (new URL(response.url()).searchParams.has('filter[merchantGroup]'))
      pages.push(
        response
          .json()
          .then(({transactions}: BankTransactionsResponse) => transactions.map(({id}) => id)),
      );
  });
  return pages;
}

test('merchant history lists every transaction at the merchant, loads more under a finger, and opens one', async ({
  page,
  bankData,
  browserName,
}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: Array.from({length: 45}, (_, index) =>
          payment(
            new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10),
            `-${index + 1}.00`,
          ),
        ),
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await row(page, '-€45.00').open.click();
  const details = transactionDetails(page);
  await expect(details.merchantHistory).toContainText('45 transactions');
  const ids = bankAccounts[0].transactionIds;
  const pages = recordMerchantPages(page);
  await details.merchantHistory.click();
  await expect(details.step).toHaveText('Merchant history');
  await expect(details.history).toHaveCount(30);
  await expect(async () => {
    await scrollUnderFinger(page, await boxOf(details.root), browserName);
    await expect(details.history).toHaveCount(45, {timeout: 1000});
  }).toPass();
  await expect(details.root.getByText('All 45 transactions')).toBeVisible();
  const listed = (await Promise.all(pages)).flat();
  expect(listed).toHaveLength(45);
  expect(new Set(listed)).toEqual(new Set(ids));

  await details.history.filter({hasText: '-€1.00'}).getByRole('button').click();
  await expect(details.step).toHaveText('Transaction');
  await expect(details.amount).toHaveText('-€1.00');
});
