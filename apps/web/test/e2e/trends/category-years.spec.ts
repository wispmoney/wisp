import type {TestBankTransactionInput} from '@wisp/contracts';

import {HOME_NOW} from '../../data/home-bank-data.data';
import {accountsPage, expect, test} from '../../fixtures';
import {mockBankRefresh} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {categoryPeriods, categorySpent} from '../../utils/trends';

const GROCERIES = '/trends/categories/GROCERIES';
const paid = (year: number): TestBankTransactionInput => ({
  amount: `-${year - 1900}.00`,
  bookingDate: `${year}-03-10`,
  counterpartyName: 'Example Market',
  category: 'GROCERIES',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});
const since = (first: number) => ({
  syncedAt: HOME_NOW.toISOString(),
  accounts: [
    {
      balance: '100.00',
      transactionsFetchedThrough: '2026-11-05',
      transactions: Array.from({length: 2027 - first}, (_, index) => paid(first + index)),
    },
  ],
});

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

for (const width of [390, 1480])
  test(`at ${width}px, with data since 1995 older years open from Earlier, by press and by keyboard`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(since(1995));
    await page.goto(GROCERIES);
    const tabs = categoryPeriods(page).getByRole('tab');
    const chosen = categoryPeriods(page).getByRole('tab', {selected: true});
    const {amount, region} = categorySpent(page);
    const layer = page.locator('[data-layer]');
    const year = (name: string) =>
      layer.getByRole('menuitemradio', {name}).or(layer.getByRole('button', {name, exact: true}));
    await expect(tabs).toHaveText([
      'This month',
      '6 months',
      '12 months',
      '20 years',
      '2026',
      '2025',
      '2024',
      '2023',
      'Earlier',
    ]);
    await expect(categoryPeriods(page).getByRole('tab', {name: 'Last 20 years'})).toBeVisible();
    const {y} = await boxOf(region);

    await tabs.last().click();
    await expect(year('2022')).toBeVisible();
    await year('2009').click();
    await expect(page).toHaveURL(`${GROCERIES}?interval=year&period=2009-01-01`);
    await expect(amount).toHaveText('€109.00');
    await expect(layer).toHaveCount(0);
    await expect(chosen).toHaveText('2009');
    await expect(chosen).toHaveAccessibleName('2009, earlier years');
    await expect(chosen).toBeInViewport({ratio: 1});
    await expect(chosen).toBeFocused();
    expect((await boxOf(region)).y).toBe(y);

    await page.keyboard.press('Enter');
    await expect(year('2009')).toBeFocused();
    await page.keyboard.press('End');
    await expect(year('1995')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(amount).toHaveText('€95.00');
    await expect(chosen).toHaveText('1995');
    await expect(chosen).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.nth(7)).toBeFocused();
  });

test('the longest range of a balance older than 20 years says 20Y', async ({page, bankData}) => {
  await page.clock.setFixedTime(HOME_NOW);
  await mockBankRefresh(page);
  await bankData(since(1995));
  await page.goto('/accounts');
  const {total, balanceRange} = accountsPage(page);
  await expect(balanceRange(total).getByRole('tab')).toHaveText(['3M', '1Y', '20Y']);
});

for (const [first, opened, labels] of [
  [2026, 2026, ['All', '2026']],
  [2022, 2022, ['All', '2026', '2025', '2024', '2023', '2022']],
  [2021, 2021, ['All', '2026', '2025', '2024', '2023', '2021']],
  [1995, 2009, ['20 years', '2026', '2025', '2024', '2023', '2009']],
] as const)
  test(`with data since ${first} a link to ${opened} opens it, chosen in the strip`, async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(since(first));
    await page.goto(`${GROCERIES}?interval=year&period=${opened}-01-01`);
    await expect(categoryPeriods(page).getByRole('tab')).toHaveText([
      'This month',
      '6 months',
      '12 months',
      ...labels,
    ]);
    await expect(categorySpent(page).amount).toHaveText(`€${opened - 1900}.00`);
    await expect(categoryPeriods(page).getByRole('tab', {selected: true})).toHaveText(`${opened}`);
  });
