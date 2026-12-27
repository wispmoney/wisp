import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {
  brokenAmounts,
  cellStarts,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

test.beforeEach(({page}) => page.clock.setFixedTime(HOME_NOW));

const LONG_NAMES = [
  {alias: 'Example Shared Household Account', name: 'Example International Department Store'},
  {alias: 'Example Savings', name: 'Example Market'},
];
const SCREENS = {
  Home: (year: number) => (year === 2026 ? '/' : `/?period=${year}-11-01`),
  Transactions: (year: number) => {
    const days = JSON.stringify({from: `${year}-11-01`, to: `${year}-11-30`});
    const sort = JSON.stringify({by: 'amount', order: 'ASC'});
    return `/transactions?${new URLSearchParams(year === 2026 ? {sort} : {sort, date: days})}`;
  },
};

for (const [screen, address] of Object.entries(SCREENS))
  for (const year of [2026, 2025])
    for (const {accounts, text, cells} of [
      {accounts: 1, text: '100%', cells: 3},
      {accounts: 1, text: '150%', cells: 3},
      {accounts: 2, text: '100%', cells: 4},
      {accounts: 2, text: '150%', cells: 3},
    ])
      test(`on ${screen}, with ${accounts === 1 ? 'one account' : 'two accounts'}, dates of ${year} and ${text} text, a category and an amount are whole from 1000 px, and an account has its place only at 100%`, async ({
        page,
        bankData,
      }) => {
        await bankData({
          syncedAt: '2026-11-05T11:00:00.000Z',
          accounts: LONG_NAMES.slice(0, accounts).map(({alias, name}) => ({
            alias,
            transactionsFetchedThrough: '2026-11-05',
            transactions: [paid(`${year}-11-02`, '-1234.00', name, 'HOUSING_AND_UTILITIES')],
          })),
        });
        await setTextSize(page, text);
        await page.setViewportSize({width: 1000, height: 900});
        await page.goto(address(year));
        const row = page
          .locator('[data-transaction-row]')
          .filter({hasText: 'Example International'});
        await expect(row).toBeVisible();
        const category = row
          .getByText('Housing and utilities', {exact: true})
          .filter({visible: true});
        for (const width of [1000, 1100, 1210]) {
          await page.setViewportSize({width, height: 900});
          await expect(category).toBeVisible();
          expect(await category.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0);
          expect(await brokenAmounts(row)).toEqual([]);
          expect(await cellStarts(row)).toHaveLength(cells);
        }
      });

for (const {width, year} of [
  {width: 1000, year: 2026},
  {width: 1000, year: 2025},
  {width: 1100, year: 2026},
  {width: 1210, year: 2026},
  {width: 1440, year: 2026},
])
  for (const accounts of [1, 2])
    test(`at ${width}px, with dates of ${year} and ${accounts === 1 ? 'one account' : 'two accounts'}, a latest transaction has ${accounts === 1 ? 'no room kept for an account' : 'a place for its account'}, and the grey rows of a repeat visit stand in the same columns`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await bankData({
        accounts: ['Example Current', 'Example Savings'].slice(0, accounts).map((alias) => ({
          alias,
          transactions: [paid(`${year}-11-02`, '-12.00', 'Example Market', 'GROCERIES')],
        })),
      });
      await page.goto(SCREENS.Home(year));
      const {latest} = home(page);
      const row = latest.locator('[data-transaction-row]').first();
      await expect(row).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      const loaded = await cellStarts(row);
      expect(loaded).toHaveLength(accounts === 1 ? 3 : 4);

      await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
      const held = [
        await holdRequests(page, '**/bank-transactions?**'),
        await holdRequests(page, '**/bank-connections'),
      ];
      try {
        await page.reload();
        const grey = page.locator('[data-bones="latest"], section[data-opener-part="latest"]');
        const line = grey.locator('[data-bone-row] > div').first();
        await expect(line).toBeVisible();
        expect(layoutShifts(loaded, await cellStarts(line))).toEqual([]);
      } finally {
        for (const release of held) release();
      }
      await expect(row).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      expect(layoutShifts(loaded, await cellStarts(row))).toEqual([]);
    });
