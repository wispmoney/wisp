import type {Page} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectGreyRowsInPlace} from '../../utils/grey-rows';
import {
  recordLayer,
  recordedLayerFrames,
  settledLayerFrames,
  topsAfterRelease,
} from '../../utils/layer-frames';
import {
  brokenAmounts,
  cellStarts,
  dragFingerDown,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {SAVED_DATA_KEY} from '../../utils/saved-data';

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
    return `/transactions?${new URLSearchParams({sort, date: days})}`;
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
        await expectLoaded(page.getByRole('main'));
        await expect(
          row.getByText(year === 2026 ? '2 Nov' : '2 Nov 2025', {exact: true}),
        ).toBeVisible();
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

const NEW_YEAR = '/?interval=custom&period=2025-12-20&to=2026-01-10';

const USUAL = {address: '/', days: ['2026-11-02'], text: '100%', fits: true};
const OVER_NEW_YEAR = {...USUAL, width: 1000, address: NEW_YEAR};

for (const {width, what, address, days, text, fits} of [
  ...[1000, 1100, 1210, 1440].map((width) => ({
    ...USUAL,
    width,
    what: 'dates of this year',
  })),
  ...[
    {width: 1000, fits: false},
    {width: 1210, fits: false},
    {width: 1280, fits: false},
    {width: 1440, fits: true},
  ].map((at) => ({...USUAL, ...at, text: '150%', what: '150% text'})),
  {
    ...USUAL,
    width: 1000,
    what: 'dates of 2025',
    address: SCREENS.Home(2025),
    days: ['2025-11-02'],
  },
  {
    ...OVER_NEW_YEAR,
    what: 'days on both sides of New Year',
    days: ['2025-12-30', '2026-01-05'],
  },
  {
    ...OVER_NEW_YEAR,
    what: "a period over New Year with this year's payments alone",
    days: ['2026-01-05'],
  },
])
  for (const {accounts, cells} of [
    {accounts: ['Example Current'], cells: 3},
    {accounts: ['Example Current', 'Example Savings'], cells: fits ? 4 : 3},
  ])
    test(`at ${width}px, with ${what} and ${accounts.length === 1 ? 'one account' : 'two accounts'}, the grey rows of a repeat visit stand in the ${cells} columns the payments have before their amount`, async ({
      page,
      bankData,
    }) => {
      await setTextSize(page, text);
      await page.setViewportSize({width, height: 900});
      await bankData({
        accounts: accounts.map((alias) => ({
          alias,
          transactions: days.map((day) => paid(day, '-1234.00', 'Example Market', 'GROCERIES')),
        })),
      });
      await page.goto(address);
      const grey = page.locator('[data-bones="latest"], [data-opener-part="latest"]');
      await expectGreyRowsInPlace(page, grey, cells);
    });

const GREY_HOME = {
  screen: 'Home',
  address: SCREENS.Home(2025),
  grey: ':is([data-bones="latest"], [data-opener-part="latest"])',
};
const GREY_TRANSACTIONS = {
  screen: 'Transactions',
  address: SCREENS.Transactions(2025),
  grey: 'main',
};

for (const {screen, address, grey, visit, before} of [
  {...GREY_HOME, visit: 'repeat', before: [GREY_HOME.address]},
  {...GREY_TRANSACTIONS, visit: 'first', before: []},
  {...GREY_TRANSACTIONS, visit: 'repeat', before: [GREY_TRANSACTIONS.address]},
])
  test(`on a ${visit} visit to ${screen} whose main currency answers last, the columns of grey rows and payments stand where they stay`, async ({
    page,
    bankData,
  }) => {
    const chosen = await chooseCurrencyElsewhere(page, 'CHF');
    expect(chosen.status()).toBe(200);
    await bankData({
      accounts: ['Example Current', 'Example Savings'].map((alias) => ({
        alias,
        currency: 'CHF',
        transactions: [
          {...paid('2025-11-02', '-1.00', 'Example Market', 'GROCERIES'), currency: 'CHF'},
        ],
      })),
    });
    await setTextSize(page, '150%');
    await page.setViewportSize({width: 1000, height: 900});
    const main = page.getByRole('main');
    const row = page.locator('[data-transaction-row]').first();
    for (const earlier of before) {
      await page.goto(earlier);
      await expect(row).toBeVisible();
      await expectLoaded(main);
      await page.evaluate((key) => localStorage.removeItem(key), SAVED_DATA_KEY);
    }
    const payments = await holdRequests(page, '**/bank-transactions?**');
    const currency = await holdRequests(page, '**/reporting-currency');
    try {
      await page.goto(address);
      const line = page.locator(`${grey} [data-bone-row] > div`).first();
      await expect(line).toBeVisible();
      const waiting = await cellStarts(line);
      const listed = page.waitForResponse('**/bank-transactions?**');
      payments();
      await (await listed).finished();
      await nextFrames(page);
      await expect(row).toBeHidden();
      currency();
      await expectLoaded(main);
      expect(layoutShifts(waiting, await cellStarts(row))).toEqual([]);
    } finally {
      payments();
      currency();
    }
  });

for (const [way, close, pulled] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape'), 0],
  ['a finger', (page: Page) => dragFingerDown(page, {x: 195, y: 22}, 400), 360],
] as const)
  test.describe('by touch', () => {
    test.use({viewport: {width: 390, height: 844}, hasTouch: true});

    test(`on a phone a payment opened from Home slides down from where it stands when ${way} closes it, and Home is there with its row in focus`, async ({
      page,
      bankData,
      browserName,
    }) => {
      test.skip(
        way === 'a finger' && browserName !== 'chromium',
        'A pull is sent through Chromium CDP.',
      );
      await bankData({
        accounts: [
          {
            name: 'Example Current',
            transactions: [paid('2026-11-02', '-12.00', 'Example Shop', 'SHOPPING')],
          },
        ],
      });
      await page.goto('/');
      const row = home(page).latest.getByRole('link', {name: /Example Shop/});
      await row.click();
      await expect(page).toHaveURL(/\/\?open=transaction\./);
      await expect(page.getByRole('dialog')).toContainText('Example Shop');
      await recordLayer(page);
      const open = (await settledLayerFrames(page)).pop()!;
      await recordLayer(page);
      await close(page);
      await expect(page.locator('[data-layer]')).toHaveCount(0);
      const closing = await recordedLayerFrames(page);
      const leaving = await topsAfterRelease(page, open.top + pulled);
      expect(leaving.some((top) => top > leaving[0] + 1 && top < 843)).toBe(true);
      expect(Math.max(...leaving)).toBeLessThanOrEqual(844);
      expect([...new Set(closing.map(({words}) => words))]).toEqual([open.words]);
      await expect(page).toHaveURL(/\/$/);
      await expect(row).toBeFocused();
    });
  });
