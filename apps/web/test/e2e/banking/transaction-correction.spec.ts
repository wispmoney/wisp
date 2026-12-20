import type {Page} from '@playwright/test';
import type {BankTransaction, BankTransactionCategoryImpact} from '@wisp/contracts';

import {expect, test} from '../../fixtures';
import {importStatement, importedTransactions} from '../../utils/statement';
import {
  chooseCategory,
  recordWrites,
  tabTo,
  transactionDetails,
  transactionRow,
} from '../../utils/transaction-details';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '-12.40', day: '2026-12-02'},
  {name: 'Example Bakery', amount: '-8.10', day: '2026-12-05'},
  {name: 'Example Bakery', amount: '-6.30', day: '2026-12-08'},
  {name: 'Example Hardware', amount: '-48.00', day: '2026-12-09'},
];

async function importBakery(page: Page) {
  await importStatement(page, PAYMENTS);
  const rows = await importedTransactions(page);
  const byAmount = (amount: string) => rows.find((row) => Number(row.amount) === Number(amount))!;
  return {first: byAmount('-12.40'), second: byAmount('-8.10'), third: byAmount('-6.30')};
}

async function categories(page: Page, ...rows: BankTransaction[]) {
  const stored = await importedTransactions(page);
  return rows.map(({id}) => {
    const row = stored.find((candidate) => candidate.id === id)!;
    return {category: row.category, source: row.categorySource};
  });
}

const MANUAL_GROCERIES = {category: 'GROCERIES', source: 'MANUAL'};
const FOLLOWED_GROCERIES = {category: 'GROCERIES', source: 'HISTORY'};

for (const viewport of [
  {name: 'phone', size: {width: 390, height: 844}},
  {name: 'desktop', size: {width: 1280, height: 900}},
]) {
  test(`on a ${viewport.name}, correcting a transaction with one of its two similar ones changes exactly those two, and Undo puts both back`, async ({
    page,
    freshAccount: _account,
  }) => {
    const {first, second, third} = await importBakery(page);
    const before = await categories(page, first, second, third);
    await page.setViewportSize(viewport.size);
    await page.goto('/transactions');
    const writes = recordWrites(page);

    await transactionRow(page, first.id).click();
    const details = transactionDetails(page);
    await expect(details.getByRole('heading', {name: 'Example Bakery'})).toBeVisible();
    await expect(details.getByTestId('transaction-amount')).toHaveText('-€12.40');
    await expect(details.getByText('2 Dec 2026')).toBeVisible();

    await chooseCategory(details, 'Groceries');
    const similar = details.getByRole('group', {name: '2 similar transactions'});
    await expect(similar.getByRole('checkbox')).toHaveCount(2);
    for (const box of await similar.getByRole('checkbox').all())
      await expect(box).not.toBeChecked();
    await expect(details.getByRole('button', {name: 'Update 1 transaction'})).toBeVisible();
    const effect = details.getByRole('region', {name: 'December 2026 · All visible accounts'});
    await expect(effect).toContainText(
      'Uncategorized€74.80 → becomes €62.40Groceries€0.00 → becomes €12.40',
    );

    await similar.getByRole('checkbox', {name: /-€8\.10/}).click();
    await expect(effect).toContainText(
      'Uncategorized€74.80 → becomes €54.30Groceries€0.00 → becomes €20.50',
    );
    expect(writes).toEqual([]);
    await details.getByRole('button', {name: 'Update 2 transactions'}).click();

    await expect(details.getByRole('heading', {name: 'Transaction'})).toBeVisible();
    await expect(details.getByTestId('transaction-category')).toContainText('2 updatedGroceries');
    await expect(details.getByRole('status')).toHaveText('2 transactions updated');
    const undo = details.getByRole('button', {name: 'Undo'});
    await expect(undo).toBeVisible();
    expect(writes).toEqual([`PATCH /bank-transactions/${first.id}/category`]);
    expect(await categories(page, first, second, third)).toEqual([
      MANUAL_GROCERIES,
      FOLLOWED_GROCERIES,
      before[2],
    ]);
    await expect(page.getByTestId(`bank-transaction-row-${second.id}`)).toContainText('Groceries');

    await undo.click();
    await expect(details.getByRole('status')).toHaveText('Change undone');
    await expect(details.getByTestId('transaction-category')).toContainText('Undone');
    await expect(undo).toBeHidden();
    await expect(details.getByTestId('transaction-category')).not.toContainText('Groceries');
    expect(await categories(page, first, second, third)).toEqual(before);
    expect(writes.filter((write) => write.startsWith('POST'))).toHaveLength(1);
  });
}

test('an unfinished correction survives crossing 1000 px both ways and turning the phone, and nothing is written before it is confirmed', async ({
  page,
  freshAccount: _account,
}) => {
  const {first, second, third} = await importBakery(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  const writes = recordWrites(page);
  const details = transactionDetails(page);

  await transactionRow(page, first.id).click();
  await chooseCategory(details, 'Groceries');
  await details.getByRole('checkbox', {name: /-€6\.30/}).click();

  for (const size of [
    {width: 390, height: 844},
    {width: 844, height: 390},
    {width: 1280, height: 900},
    {width: 390, height: 844},
  ]) {
    await page.setViewportSize(size);
    await expect(details.getByRole('heading', {name: 'Review changes'})).toBeVisible();
    await expect(details.getByRole('checkbox', {name: /-€6\.30/})).toBeChecked();
    await expect(details.getByRole('checkbox', {name: /-€8\.10/})).not.toBeChecked();
  }
  expect(writes).toEqual([]);

  await details.getByRole('button', {name: 'Update 2 transactions'}).click();
  await expect(details.getByRole('button', {name: 'Undo'})).toBeVisible();
  expect((await categories(page, first, third)).map(({category}) => category)).toEqual([
    'GROCERIES',
    'GROCERIES',
  ]);
  expect((await categories(page, second))[0].category).not.toBe('GROCERIES');
});

test('a correction works by keyboard alone, and a transaction opened by link and corrected out of the filtered list hands focus to the next one', async ({
  page,
  freshAccount: _account,
}) => {
  const {second, third} = await importBakery(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions?search=bakery');
  const details = transactionDetails(page);
  const correct = async (find: string, count: number) => {
    await tabTo(page, details.getByTestId('transaction-category'));
    await page.keyboard.press('Enter');
    await tabTo(page, details.getByRole('combobox', {name: 'Find category'}));
    await page.keyboard.type(find);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(details.getByRole('heading', {name: 'Review changes'})).toBeVisible();
    if (count > 1) {
      await tabTo(page, details.getByRole('checkbox', {name: /-€6\.30/}));
      await page.keyboard.press('Space');
    }
    const update = `Update ${count} ${count === 1 ? 'transaction' : 'transactions'}`;
    await tabTo(page, details.getByRole('button', {name: update}));
    await page.keyboard.press('Enter');
    await expect(details.getByRole('button', {name: 'Undo'})).toBeVisible();
  };

  const row = transactionRow(page, second.id);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(details.getByRole('heading', {name: 'Example Bakery'})).toBeVisible();
  await correct('groc', 2);
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(row).toBeFocused();

  await page.goto(
    `/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES']))}&transactionId=${third.id}`,
  );
  await expect(page.getByTestId('bank-transaction-ledger').getByRole('listitem')).toHaveCount(2);
  await expect(details.getByRole('heading', {name: 'Example Bakery'})).toBeVisible();
  await correct('eating', 1);
  await expect(page.getByTestId(`bank-transaction-row-${third.id}`)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(transactionRow(page, second.id)).toBeFocused();
});

async function reviewWithSecondTicked(page: Page) {
  const {first, second, third} = await importBakery(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  const details = transactionDetails(page);
  await transactionRow(page, first.id).click();
  await chooseCategory(details, 'Groceries');
  await details.getByRole('checkbox', {name: /-€8\.10/}).click();
  return {details, first, second, third};
}

const correctionUrl = (id: string) => `**/bank-transactions/${id}/category`;

test('while a correction is saving, reopening its transaction from another one shows it saving until it lands', async ({
  page,
  freshAccount: _account,
}) => {
  const {details, first, second} = await reviewWithSecondTicked(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(correctionUrl(first.id), async (route) => {
    await held;
    await route.fallback();
  });

  const update = details.getByRole('button', {name: /Saving…|Update 1 transaction/});
  try {
    await details.getByRole('button', {name: 'Update 2 transactions'}).click();
    await transactionRow(page, second.id).click();
    await expect(details.getByTestId('transaction-amount')).toHaveText('-€8.10');
    await transactionRow(page, first.id).click();
    await expect(details.getByTestId('transaction-amount')).toHaveText('-€12.40');
    await chooseCategory(details, 'Eating out');
    await expect(update).toHaveAttribute('aria-busy', 'true');
  } finally {
    release();
  }
  await expect(update).not.toHaveAttribute('aria-busy');
  expect((await categories(page, first))[0]).toEqual(MANUAL_GROCERIES);
});

test('a correction the server refuses keeps the draft, says nothing changed, and saves on Try again', async ({
  page,
  freshAccount: _account,
}) => {
  const {details, first, second} = await reviewWithSecondTicked(page);
  await page.route(correctionUrl(first.id), (route) =>
    route.fulfill({status: 422, json: {message: 'Unprocessable entity'}}),
  );

  await details.getByRole('button', {name: 'Update 2 transactions'}).click();
  await expect(details.getByRole('alert')).toHaveText(
    "Couldn't save the change. Nothing was changed.",
  );
  await expect(details.getByRole('heading', {name: 'Review changes'})).toBeVisible();
  await expect(details.getByRole('checkbox', {name: /-€8\.10/})).toBeChecked();
  await expect(page.getByRole('region', {name: /Notifications/}).getByRole('listitem')).toHaveCount(
    0,
  );
  expect((await categories(page, first))[0].category).toBeNull();

  await page.unroute(correctionUrl(first.id));
  await details.getByRole('button', {name: 'Try again'}).click();
  await expect(details.getByRole('button', {name: 'Undo'})).toBeVisible();
  expect((await categories(page, first, second)).map(({category}) => category)).toEqual([
    'GROCERIES',
    'GROCERIES',
  ]);
});

test('when the connection drops during a correction, Wisp checks whether it arrived before offering another try', async ({
  page,
  freshAccount: _account,
}) => {
  const {details, first} = await reviewWithSecondTicked(page);
  await page.route(correctionUrl(first.id), (route) => route.abort('internetdisconnected'));

  await details.getByRole('button', {name: 'Update 2 transactions'}).click();
  await expect(details.getByRole('alert')).toHaveText(
    "Couldn't save the change. Nothing was changed.",
  );
  await expect(details.getByRole('checkbox', {name: /-€8\.10/})).toBeChecked();

  await page.unroute(correctionUrl(first.id));
  await page.route(correctionUrl(first.id), async (route) => {
    await route.fetch();
    await route.abort('internetdisconnected');
  });
  await details.getByRole('button', {name: 'Try again'}).click();
  await expect(details.getByRole('heading', {name: 'Transaction'})).toBeVisible();
  await expect(details.getByTestId('transaction-category')).toContainText('Groceries');
  expect((await categories(page, first))[0]).toEqual(MANUAL_GROCERIES);
});

test('a saved correction shows as saved even when refreshing the list fails, the refresh can be tried again, and reopening the transaction offers no Undo', async ({
  page,
  freshAccount: _account,
}) => {
  const {details, first, second} = await reviewWithSecondTicked(page);
  let listFails = true;
  await page.route(
    (url) => url.pathname.endsWith('/bank-transactions'),
    (route) =>
      listFails
        ? route.fulfill({status: 429, json: {message: 'Too many requests'}})
        : route.fallback(),
  );

  await details.getByRole('button', {name: 'Update 2 transactions'}).click();
  await expect(details.getByRole('button', {name: 'Undo'})).toBeVisible();
  await expect(details.getByTestId('transaction-category')).toContainText('Groceries');
  await expect(
    details.getByText("Saved. Couldn't refresh the rest of your transactions."),
  ).toBeVisible();
  await expect(page.getByTestId(`bank-transaction-row-${second.id}`)).not.toContainText(
    'Groceries',
  );

  listFails = false;
  await details.getByRole('button', {name: 'Try again'}).click();
  await expect(
    details.getByText("Saved. Couldn't refresh the rest of your transactions."),
  ).toBeHidden();
  await expect(page.getByTestId(`bank-transaction-row-${second.id}`)).toContainText('Groceries');

  await details.getByRole('button', {name: 'Close', exact: true}).click();
  await transactionRow(page, first.id).click();
  await expect(details.getByTestId('transaction-category')).toContainText('Groceries');
  await expect(details.getByRole('button', {name: 'Undo'})).toHaveCount(0);
});

const impactUrl = (id: string) => `**/bank-transactions/${id}/category-impact?*`;

test('a ticked similar transaction that is left out of totals moves no spending in the preview', async ({
  page,
  freshAccount: _account,
}) => {
  const {first} = await importBakery(page);
  await page.route(impactUrl(first.id), async (route) => {
    const response = await route.fetch();
    const impact = (await response.json()) as BankTransactionCategoryImpact;
    await route.fulfill({
      response,
      json: {
        ...impact,
        transactions: impact.transactions.map((row) => ({
          ...row,
          leftOutOfTotals: Number(row.amount) === -8.1,
        })),
      },
    });
  });
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  const details = transactionDetails(page);
  await transactionRow(page, first.id).click();
  await chooseCategory(details, 'Groceries');
  await details.getByRole('checkbox', {name: /-€8\.10/}).click();

  await expect(details.getByRole('button', {name: 'Update 2 transactions'})).toBeVisible();
  await expect(
    details.getByRole('region', {name: 'December 2026 · All visible accounts'}),
  ).toContainText('Uncategorized€74.80 → becomes €62.40Groceries€0.00 → becomes €12.40');
});

test('until the similar transactions load, the correction offers Try again and saves nothing', async ({
  page,
  freshAccount: _account,
}) => {
  const {first} = await importBakery(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  const writes = recordWrites(page);
  const details = transactionDetails(page);
  let fails = true;
  await page.route(impactUrl(first.id), (route) =>
    fails
      ? route.fulfill({status: 500, json: {message: 'Internal server error'}})
      : route.fallback(),
  );

  await transactionRow(page, first.id).click();
  await chooseCategory(details, 'Groceries');
  await expect(details.getByText("Couldn't find similar transactions")).toBeVisible();
  await expect(details.getByRole('button', {name: /^Update/})).toBeHidden();
  expect(writes).toEqual([]);

  fails = false;
  await details.getByRole('button', {name: 'Try again'}).click();
  await expect(details.getByRole('group', {name: '2 similar transactions'})).toBeVisible();
  await expect(details.getByRole('button', {name: 'Update 1 transaction'})).toBeVisible();
});

test('a correction that sends similar transactions back to automatic categorization says so, and names how many are shown', async ({
  page,
  freshAccount: _account,
}) => {
  const {first, second, third} = await importBakery(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  const details = transactionDetails(page);
  const listed = [second, third].map((row) => ({
    id: row.id,
    transactionDate: null,
    bookingDate: row.bookingDate,
    displayDescription: 'Example Bakery',
    amount: row.amount,
    currency: 'EUR',
    category: 'GROCERIES',
    categoryStatus: 'COMPLETED',
    categorySource: 'HISTORY',
    leftOutOfTotals: false,
  }));
  await page.route(impactUrl(first.id), (route) =>
    route.fulfill({json: {action: 'RECHECK', category: null, transactions: listed, total: 640}}),
  );

  await transactionRow(page, first.id).click();
  await chooseCategory(details, 'Eating out');
  await expect(details.getByRole('group', {name: '2 similar transactions'})).toContainText(
    'Tick the ones to categorize again automatically.',
  );
  await expect(details.getByText('Showing the newest 2 of 640.')).toBeVisible();
});

test('merchant history lists every transaction at the merchant, loads more on scrolling, and opens one', async ({
  page,
  freshAccount: _account,
}) => {
  const payments = Array.from({length: 14}, (_, index) => ({
    name: 'Example Bakery',
    amount: `-${index + 1}.00`,
    day: `2026-11-${String(index + 1).padStart(2, '0')}`,
  }));
  await importStatement(page, payments);
  const rows = await importedTransactions(page);
  const newest = rows.find(({amount}) => Number(amount) === -14)!;
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  const details = transactionDetails(page);

  await transactionRow(page, newest.id).click();
  await expect(details.getByRole('button', {name: /^Merchant history/})).toContainText(
    '14 transactions',
  );
  await details.getByRole('button', {name: /^Merchant history/}).click();
  await expect(details.getByRole('heading', {name: 'Merchant history'})).toBeVisible();
  const listed = details.getByRole('list', {name: 'Merchant transactions'}).getByRole('listitem');
  await expect(listed).toHaveCount(10);
  const box = (await listed.first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 3000);
  await expect(listed).toHaveCount(14);
  await expect(details.getByText('All 14 transactions')).toBeVisible();
  const amounts = await listed.allTextContents();
  expect(new Set(amounts).size).toBe(14);

  await listed.filter({hasText: '-€1.00'}).getByRole('button').click();
  await expect(details.getByRole('heading', {name: 'Transaction'})).toBeVisible();
  await expect(details.getByTestId('transaction-amount')).toHaveText('-€1.00');
});
