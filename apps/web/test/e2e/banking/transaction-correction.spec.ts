import type {Page} from '@playwright/test';
import type {BankTransaction} from '@wisp/contracts';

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

    await similar.getByRole('checkbox', {name: /-€8\.10/}).click();
    expect(writes).toEqual([]);
    await details.getByRole('button', {name: 'Update 2 transactions'}).click();

    await expect(details.getByRole('heading', {name: 'Transaction'})).toBeVisible();
    await expect(details.getByRole('button', {name: /^Category/})).toContainText('Groceries');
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
    await expect(undo).toBeHidden();
    await expect(details.getByRole('button', {name: /^Category/})).not.toContainText('Groceries');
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

test('a correction works by keyboard alone, and a transaction corrected out of the filtered list hands focus to the next one', async ({
  page,
  freshAccount: _account,
}) => {
  const {second, third} = await importBakery(page);
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions?search=bakery');
  const details = transactionDetails(page);
  const correct = async (find: string, count: number) => {
    await tabTo(page, details.getByRole('button', {name: /^Category/}));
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

  await page.goto(`/transactions?categories=${encodeURIComponent(JSON.stringify(['GROCERIES']))}`);
  await expect(page.getByTestId('bank-transaction-ledger').getByRole('listitem')).toHaveCount(2);
  await transactionRow(page, third.id).focus();
  await page.keyboard.press('Enter');
  await correct('eating', 1);
  await expect(page.getByTestId(`bank-transaction-row-${third.id}`)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(transactionRow(page, second.id)).toBeFocused();
});
