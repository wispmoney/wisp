import type {Page} from '@playwright/test';
import type {
  BankTransactionNoteUpdate,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';
import {readFile} from 'node:fs/promises';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  expect,
  messages,
  notice,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {runClock, skipClock} from '../../utils/clock';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {categorizeElsewhere} from '../../utils/transaction-category';
import {saveNote} from '../../utils/transaction-details';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const MINUTE = 60_000;
const NOW = new Date('2026-12-10T12:00:00.000Z');

const PHONE = {viewport: {width: 390, height: 844}, hasTouch: true};
const DESKTOP = {viewport: {width: 1440, height: 900}, hasTouch: false};

const dock = (page: Page) => page.getByRole('navigation', {name: 'Primary'});

const payment = (
  bookingDate: string,
  amount: string,
  name: string,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  description: name,
  counterpartyName: name,
  category: 'SHOPPING',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  ...overrides,
});

async function openCafes(
  page: Page,
  bankData: BankData,
  overrides: Partial<TestBankTransactionInput>[] = [],
) {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          payment('2026-12-08', '-4.50', 'Example Cafe', overrides[0]),
          payment('2026-12-07', '-3.20', 'Example Cafe', overrides[1]),
          payment('2026-12-06', '-23.40', 'Example Market', overrides[2]),
          payment('2026-11-12', '-6.00', 'Example Cafe', overrides[3]),
          payment('2026-11-08', '-4.00', 'Example Cafe', overrides[4]),
        ],
      },
    ],
  });
  await page.goto('/transactions');
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(5);
  return {
    ids: bankAccounts[0].transactionIds,
    rows: [0, 1, 2, 3, 4].map((index) => rowParts(list.rows.nth(index))),
  };
}

async function pickFirstTwo(page: Page, rows: ReturnType<typeof rowParts>[]) {
  const {start, count} = bulkEditing(page);
  await start();
  await expect(count).toHaveText('0 selected');
  for (const {open} of rows.slice(0, 2)) await open.click();
  await expect(count).toHaveText('2 selected');
}

for (const {device, use} of [
  {device: 'a phone', use: PHONE},
  {device: 'a computer', use: DESKTOP},
])
  test.describe(`on ${device}`, () => {
    test.use(use);

    test('a category for picked transactions shows what else would change before saving, and Undo in the toast takes all of it back', async ({
      page,
      bankData,
    }) => {
      const {rows} = await openCafes(page, bankData);
      const bulk = bulkEditing(page);
      await pickFirstTwo(page, rows);
      await bulk.chooseCategory('Eating out');
      await expect(bulk.sheet).toContainText('Eating out');
      await expect(bulk.sheet).toContainText('2 selected transactions');
      await expect(bulk.sheet).toContainText('2 more from this merchant');
      await expect(bulk.save).toHaveAccessibleName('Update 2 transactions');
      await bulk.similar.click();
      await expect(bulk.similarRows).toHaveCount(2);
      await expect(bulk.similarRows.first()).toContainText('Shopping');
      await expect(bulk.save).toHaveAccessibleName('Update 4 transactions');
      await bulk.save.click();

      const toast = notice(page);
      await expect(toast.root).toContainText('4 transactions changed to Eating out');
      await expect(bulk.bar).toHaveCount(0);
      await expect(bulk.ended).toBeAttached();
      await expect(transactionsMenu(page).more).toBeFocused();
      await expect(dock(page)).toBeVisible();
      for (const index of [0, 1, 3, 4]) await expect(rows[index].line).toHaveText('Eating out');

      await toast.undo.click();
      await expect(toast.root).toHaveText('Change undone');
      for (const {line} of rows) await expect(line).toHaveText('Shopping');
      await transactionsMenu(page).open();
      await expect(transactionsMenu(page).select).toBeVisible();
      await expect(transactionsMenu(page).undo).toHaveCount(0);
    });

    test('a bulk category leaves similar transactions as they are when choices made elsewhere change what they would get, and says so', async ({
      page,
      bankData,
    }) => {
      const {ids, rows} = await openCafes(page, bankData);
      const bulk = bulkEditing(page);
      await pickFirstTwo(page, rows);
      await bulk.chooseCategory('Eating out');
      await bulk.similar.click();
      await expect(bulk.save).toHaveAccessibleName('Update 4 transactions');
      await categorizeElsewhere(page, ids[4], 'HEALTH');

      await bulk.save.click();

      await expect(notice(page).root).toContainText(
        '2 transactions changed to Eating out. 2 similar transactions stay as they were, because your choices changed.',
      );
      for (const [index, category] of [
        'Eating out',
        'Eating out',
        'Shopping',
        'Shopping',
        'Health and fitness',
      ].entries())
        await expect(rows[index].line).toHaveText(category);
    });

    test('a tag says how many already have it, the toast waits under the mouse and keyboard focus, and Undo in the menu works once it is gone', async ({
      page,
      bankData,
    }) => {
      await page.clock.install({time: NOW});
      await openCafes(page, bankData, [{tags: [{name: 'Example trip', color: 'blue'}]}]);
      const list = transactionList(page);
      const rows = [0, 1].map((index) => rowParts(list.rows.nth(index)));
      const bulk = bulkEditing(page);
      const toast = notice(page);
      const menu = transactionsMenu(page);
      await pickFirstTwo(page, rows);
      await bulk.tag.click();
      await expect(bulk.save).toBeDisabled();
      await bulk.option('Example trip').click();
      await expect(bulk.sheet.getByText('1 already has this tag', {exact: true})).toBeVisible();
      await expect(bulk.save).toHaveAccessibleName('Tag 2 transactions');
      await bulk.save.click();
      await expect(toast.root).toContainText('1 transaction tagged with Example trip');
      await expect(rows[1].open).toHaveAccessibleName(/tagged Example trip/);

      await toast.root.hover();
      await runClock(page, 20_000);
      await expect(toast.root).toBeVisible();
      await page.mouse.move(0, 0);
      await page.keyboard.press('F6');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(toast.undo).toBeFocused();
      await runClock(page, 20_000);
      await expect(toast.root).toBeVisible();
      await list.title.focus();
      await page.clock.runFor(6_100);
      await expect(toast.root).toHaveCount(0);

      await menu.open();
      await menu.undo.click();
      await expect(toast.root).toHaveText('Change undone');
      await expect(rows[1].open).not.toHaveAccessibleName(/tagged/);
      await expect(rows[0].open).toHaveAccessibleName(/tagged Example trip/);
      await menu.open();
      await expect(menu.select).toBeVisible();
      await expect(menu.undo).toHaveCount(0);
    });

    test('while offline the bar keeps its size and the focus and says in words that saving needs a connection, as do Undo in the menu and the unavailable actions', async ({
      page,
      context,
      bankData,
    }) => {
      const {rows} = await openCafes(page, bankData);
      const bulk = bulkEditing(page);
      const menu = transactionsMenu(page);
      await pickFirstTwo(page, rows);
      await bulk.chooseCategory('Eating out');
      await bulk.save.click();
      await expect(notice(page).root).toBeVisible();
      await bulk.start();
      await animationsSettled(bulk.bar);
      const parts = async () =>
        Promise.all([bulk.bar, bulk.category, bulk.tag, bulk.totals].map(boxOf));
      const online = await parts();
      await expect(bulk.category).toBeDisabled();
      await expect(bulk.count).toHaveText('0 selected');

      await context.setOffline(true);
      for (const {open} of rows.slice(0, 2)) await open.click();
      await expect(bulk.count).toHaveText('Offline · Connect to save');
      for (const action of [bulk.category, bulk.tag, bulk.totals]) {
        await expect(action).toBeDisabled();
        await expect(action).toHaveAccessibleDescription('Offline · Connect to save');
      }
      expect(layoutShifts(online, await parts())).toEqual([]);
      for (const button of [bulk.tag, bulk.all]) {
        await context.setOffline(false);
        await expect(button).toBeEnabled();
        await button.focus();
        await context.setOffline(true);
        await expect(button).toBeDisabled();
        await page.keyboard.press('Enter');
        await expect(button).toBeFocused();
      }
      await expect(bulk.sheet).toHaveCount(0);
      await bulk.cancel.click();
      await menu.open();
      await expect(menu.undo).toBeDisabled();
      await expect(menu.undo).toHaveText('Undo last bulk editOffline · Connect to undo');
      await page.keyboard.press('Escape');

      await context.setOffline(false);
      await menu.open();
      await expect(menu.undo).toHaveText('Undo last bulk edit');
      await expect(menu.undo).toBeEnabled();
    });

    test('leaving out of totals asks which way for a mixed choice, shows the effect, and says how many Undo left alone', async ({
      page,
      bankData,
    }) => {
      const {ids, rows} = await openCafes(page, bankData, [{leftOutOfTotals: true}]);
      const bulk = bulkEditing(page);
      const toast = notice(page);
      const menu = transactionsMenu(page);
      await bulk.start();
      await animationsSettled(bulk.bar);
      const barParts = [bulk.bar, bulk.category, bulk.tag, bulk.totals];
      const before = await Promise.all(barParts.map(boxOf));
      await rows[0].open.click();
      await expect(bulk.totals).toHaveAccessibleName('Count again');
      expect(layoutShifts(before, await Promise.all(barParts.map(boxOf)))).toEqual([]);
      for (const {open} of rows.slice(1, 4)) await open.click();
      await bulk.totals.click();
      await expect(bulk.sheet).toContainText("income and spending don't count them");
      await expect(bulk.sheet.getByRole('listitem')).toHaveCount(3);
      await expect(bulk.sheet).toContainText('and 1 more');
      await bulk.sheet.getByRole('tab', {name: 'Count again'}).click();
      await expect(
        bulk.sheet.getByRole('tabpanel', {name: 'Count again'}).getByRole('listitem'),
      ).toHaveCount(3);
      await expect(bulk.save).toHaveAccessibleName('Count 4 transactions again');
      await bulk.sheet.getByRole('tab', {name: 'Leave out'}).click();
      await bulk.save.click();
      await expect(toast.root).toContainText('3 transactions left out of totals');
      for (const {leftOut} of rows.slice(0, 4)) await expect(leftOut).toHaveText('Left out');

      const elsewhere = await page.request.patch(`${API_URL}/bank-transactions/${ids[1]}/note`, {
        headers: APP_ORIGIN_HEADERS,
        data: {note: 'Example note'} satisfies BankTransactionNoteUpdate,
      });
      expect(elsewhere.ok()).toBe(true);
      await toast.root.hover();
      await toast.close.click();
      await menu.open();
      await menu.undo.click();
      await expect(toast.root).toHaveText('Undone, except 1 transaction that changed since.');
      expect(await countAfterToasts(page, messages(page))).toBe(1);
      await expect(rows[1].leftOut).toHaveText('Left out');
      await expect(rows[2].leftOut).toHaveCount(0);
    });

    test('everything that matches is changed and exported past the loaded rows, and the toast counts what changed', async ({
      page,
      bankData,
    }) => {
      const days = (index: number) =>
        new Date(Date.UTC(2026, 7, 31 - index)).toISOString().slice(0, 10);
      await bankData({
        accounts: [
          {
            transactions: [
              payment('2026-09-20', '-4.50', 'Example Cafe'),
              ...Array.from({length: 60}, (_, index) =>
                payment(days(index), '-12.00', 'Example Bookshop', {
                  leftOutOfTotals: index === 59,
                }),
              ),
            ],
          },
        ],
      });
      await page.goto('/transactions?search=Example%20Bookshop');
      const list = transactionList(page);
      const bulk = bulkEditing(page);
      await expect(list.rows).toHaveCount(50);
      await bulk.start();
      await bulk.all.click();
      await expect(bulk.count).toHaveText('60 selected');
      await bulk.totals.click();
      await expect(bulk.sheet).toContainText('and 57 more');
      await bulk.save.click();
      await expect(notice(page).root).toContainText('59 transactions left out of totals');
      const leftOut = list.rows.filter({has: page.getByText('Left out', {exact: true})});
      await expect(leftOut).toHaveCount(50);
      await list.loadRows(60);
      await expect(leftOut).toHaveCount(60);

      const menu = transactionsMenu(page);
      await menu.open();
      const download = page.waitForEvent('download');
      await menu.exportView.click();
      const [, ...lines] = (await readFile(await (await download).path(), 'utf8'))
        .trim()
        .split('\r\n');
      expect(lines).toHaveLength(60);
      for (const line of lines) expect(line).toContain('Example Bookshop');
    });
  });

test.describe('on a computer', () => {
  test.use(DESKTOP);

  test('rows that are all left out count again', async ({page, bankData}) => {
    const leftOutOfTotals = true;
    const {rows} = await openCafes(page, bankData, [{leftOutOfTotals}, {leftOutOfTotals}]);
    const bulk = bulkEditing(page);
    await pickFirstTwo(page, rows);
    await bulk.totals.click();
    await expect(bulk.sheet).toContainText('Count in totals again?');
    await bulk.save.click();
    await expect(notice(page).root).toContainText('2 transactions counted in totals again');
    for (const {leftOut} of rows.slice(0, 2)) await expect(leftOut).toHaveCount(0);
  });

  test('when more than 500 similar transactions could follow, the review says the oldest one stays as it is', async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: Array.from({length: 502}, (_, index) =>
            payment(index === 0 ? '2026-12-08' : '2026-11-10', '-12.00', 'Example Bookshop'),
          ),
        },
      ],
    });
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start();
    await rowParts(transactionList(page).rows.first()).open.click();
    await bulk.chooseCategory('Entertainment');
    await expect(bulk.sheet).toContainText('501 more from this merchant');
    await bulk.similar.click();
    await expect(bulk.sheet).toContainText('1 older one stays as it is.');
    await expect(bulk.save).toHaveAccessibleName('Update 501 transactions');
  });
});

test.describe('Undo last bulk edit in the menu', () => {
  test.use(DESKTOP);

  async function leaveTwoOut(page: Page, bankData: BankData) {
    await page.clock.install({time: NOW});
    const {rows} = await openCafes(page, bankData);
    await pickFirstTwo(page, rows);
    await bulkEditing(page).totals.click();
    await bulkEditing(page).save.click();
    await expect(notice(page).root).toContainText('2 transactions left out of totals');
    return rows;
  }

  async function menuOffersUndo(page: Page) {
    const menu = transactionsMenu(page);
    await menu.open();
    await expect(menu.select).toBeVisible();
    const offered = await menu.undo.count();
    await page.keyboard.press('Escape');
    await expect(menu.select).toHaveCount(0);
    return offered === 1;
  }

  for (const {when, happen} of [
    {
      when: 'another change',
      happen: async (page: Page, rows: ReturnType<typeof rowParts>[]) => {
        await rows[4].open.click();
        await saveNote(page, 'Example note');
        await transactionDetails(page).close.click();
      },
    },
    {when: 'a reload', happen: (page: Page) => page.reload()},
    {when: 'an hour', happen: (page: Page) => skipClock(page, 61 * MINUTE)},
  ])
    test(`stays when the page is left and opened again, and goes after ${when}`, async ({
      page,
      bankData,
    }) => {
      const rows = await leaveTwoOut(page, bankData);
      await dock(page).getByRole('link', {name: 'Home'}).click();
      await dock(page).getByRole('link', {name: 'Transactions'}).click();
      await expect(transactionList(page).rows).toHaveCount(5);
      expect(await menuOffersUndo(page)).toBe(true);
      await happen(page, rows);
      await expect(transactionList(page).rows).toHaveCount(5);
      expect(await menuOffersUndo(page)).toBe(false);
      await expect(notice(page).undo).toHaveCount(0);
    });
});
