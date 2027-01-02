import type {Locator} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {sidebar} from '../../parts/sidebar';
import {transactionList} from '../../parts/transaction-list';
import {skipClock} from '../../utils/clock';
import {boxOf, pageScrollSettled, setTextSize, wheelPage} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';

test.use({timezoneId: 'Europe/Amsterdam'});

const ROWS = 100;
const dayOf = (index: number) =>
  new Date(Date.UTC(2026, 9, 31 - Math.floor(index / 3))).toISOString().slice(0, 10);
const numbered = (index: number) => String(index + 1).padStart(3, '0');

const longList = (names: string[]) => ({
  syncedAt: HOME_NOW.toISOString(),
  accounts: [
    {
      transactions: Array.from({length: ROWS}, (_, index) =>
        paid(
          dayOf(index),
          index % 5 === 2 ? `-${1_234_567 + index}.89` : `-${index + 1}.00`,
          `${names[index % names.length]} ${numbered(index)}`,
          'GROCERIES',
        ),
      ),
    },
  ],
});

const isDrawn = (day: Locator) =>
  day
    .getByRole('listitem')
    .first()
    .evaluate((row) => row.checkVisibility({contentVisibilityAuto: true}));

async function centre(row: Locator) {
  await row.evaluate((element) => element.scrollIntoView({block: 'center'}));
  await pageScrollSettled(row.page());
}

for (const width of [390, 1440])
  for (const text of ['100%', '200%'])
    test(`at ${width}px and ${text} text, Back puts a long list of short and long rows where it was`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.clock.setFixedTime(HOME_NOW);
      await bankData(
        longList(['Example Shop', 'Example Neighbourhood Hardware and Garden Supplies']),
      );
      await page.goto('/upcoming');
      await setTextSize(page, text);
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Upcoming');
      await page.evaluate(() => document.fonts.ready);
      await sidebar(page).item('Transactions').click();
      const {rows, loadRows} = transactionList(page);
      await loadRows(ROWS);
      const read = rows.filter({hasText: numbered(79)});
      await centre(read);
      const {y} = await boxOf(read);
      await sidebar(page).item('Upcoming').click();
      await expect(rows).toHaveCount(0);
      await page.goBack();
      await expect(rows).toHaveCount(ROWS);
      await expect.poll(async () => (await boxOf(read)).y).toBeCloseTo(y, 0);
    });

test('a long list draws a day only near the screen, and the browser’s search on the page finds the others', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(longList(['Example Shop']));
  await page.goto('/transactions');
  const {days, loadRows} = transactionList(page);
  await loadRows(ROWS);
  await wheelPage(page.getByRole('main'), -20_000);
  await expect.poll(() => isDrawn(days.first())).toBe(true);
  await expect.poll(() => isDrawn(days.last())).toBe(false);
  const found = `Example Shop ${numbered(ROWS - 1)}`;
  const selected = await page.evaluate((words) => {
    const {find} = window as unknown as {find: (words: string) => boolean};
    return find.call(window, words) && getSelection()?.toString();
  }, found);
  expect(selected).toBe(found);
  await wheelPage(page.getByRole('main'), 20_000);
  await expect.poll(() => isDrawn(days.last())).toBe(true);
});

test('a day far above the one being read grows by the payments that arrive in it', async ({
  page,
  bankData,
}) => {
  await page.clock.install({time: HOME_NOW});
  await bankData(longList(['Example Shop']));
  await page.goto('/transactions');
  const {rows, days, loadRows} = transactionList(page);
  await loadRows(ROWS);
  const first = days.first();
  const read = rows.filter({hasText: numbered(ROWS - 10)});
  await centre(read);
  await expect.poll(() => isDrawn(first)).toBe(false);
  const [before, place] = [await boxOf(first), await boxOf(read)];
  const row = (await boxOf(read)).height;
  await bankData({
    syncedAt: HOME_NOW.toISOString(),
    accounts: [{transactions: [paid(dayOf(0), '-400.00', 'Example Newcomer', 'GROCERIES')]}],
  });
  await skipClock(page, 61_000);
  await refocus(page);
  await expect(rows.filter({hasText: 'Newcomer'})).toHaveCount(1);
  await expect.poll(async () => (await boxOf(first)).height).toBeCloseTo(before.height + row, 0);
  await expect.poll(async () => (await boxOf(read)).y).toBeCloseTo(place.y, 0);
  expect(await isDrawn(first)).toBe(false);
});
