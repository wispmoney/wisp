import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {
  HOME_NOW,
  OCTOBER_NOW,
  cashFlowBankData,
  homeBankData,
  inLargeForints,
  lateSavingsHome,
  toCategorize,
  waitingToCategorize,
} from '../../data/home-bank-data.data';
import {API_URL, expect, home, sidebar, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';

test('Home ignores connections that never finished authorizing', async ({page, bankData}) => {
  await bankData({status: 'PENDING_AUTHORIZATION', syncStatus: 'IDLE', accounts: [{}]});
  await page.goto('/');

  await expect(home(page).emptyStateTitle).toBeVisible();
});

test.describe('Home', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({bankData}) => {
    for (const bank of lateSavingsHome()) await bankData(bank);
  });

  test('shows the month against the usual up to the last day every account covers, the dated balance, and what to categorize', async ({
    page,
  }) => {
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.goto('/');

    await expect(home(page).periodButton).toHaveText('October 2026');
    await expect(home(page).countedDays).toHaveText('1 – 2 Oct');
    await expect(home(page).figure).toHaveText('€965.00');
    await expect(home(page).delta).toHaveText('€15.00 more than usual Usual €950.00');
    await expect(home(page).balance).toContainText('Total balance€7,584.60Updated 2 Oct');

    const needs = home(page).section('Needs you');
    await expect(needs).toContainText('2 uncategorized');
    await expectAccessible(page);
    await needs.getByRole('link', {name: 'Categorize'}).click();
    await expect(page).toHaveURL(/\/transactions\?uncategorized=true$/);
  });

  test('a month the data has not reached opens Home on the month that holds the last day every account covers', async ({
    page,
  }) => {
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');

    await expect(home(page).periodButton).toHaveText('October 2026');
    await expect(home(page).countedDays).toHaveText('1 – 2 Oct');
    await expect(home(page).figure).toHaveText('€965.00');
    await expect(home(page).chart).toHaveAttribute('aria-valuetext', /^2 October, €965\.00 spent/);
  });

  test('reopening the app lands on Home with its saved figures while they refresh', async ({
    page,
  }) => {
    await page.clock.install({time: OCTOBER_NOW});
    await page.goto('/');
    await expect(home(page).figure).toHaveText('€965.00');
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('wisp-offline-cache')?.includes('spending-pace')),
      )
      .toBe(true);
    await sidebar(page)
      .navigation.getByRole('link', {name: /^Transactions/})
      .click();
    await expect(page).toHaveURL(/\/transactions/);
    await page.goto('about:blank');

    const release = await holdRequests(page, `${API_URL}/**`, {
      when: (request) =>
        ['fetch', 'xhr'].includes(request.resourceType()) &&
        new URL(request.url()).pathname !== '/accounts/me',
    });
    try {
      await page.goto('/');
      await home(page).arrived();
      await expect(home(page).figure).toHaveText('€965.00');
      await expect(home(page).balance).toContainText('€7,584.60');
    } finally {
      release();
    }
  });
});

const sizesPerRow = async (table: Locator) => {
  const sizes = await table
    .getByRole('row')
    .filter({has: table.page().getByRole('link')})
    .evaluateAll((rows) =>
      rows.map(
        (row) =>
          new Set([...row.querySelectorAll('.figure')].map((el) => getComputedStyle(el).fontSize))
            .size,
      ),
    );
  return [...new Set(sizes)];
};

const SPENDING_PACE = '**/bank-transactions/spending-pace?**';

async function underTheMonth(page: Page) {
  const {spending} = home(page);
  const next = spending.locator('xpath=following::h2[1]');
  const [title, ...after] = await Promise.all(
    [
      spending.getByRole('heading', {name: 'Spending'}),
      spending.getByTestId('chart-room'),
      next,
    ].map(boxOf),
  );
  return after.map(({y}) => y - title.y);
}

const MONTHS: Record<string, Record<string, number>> = {
  EUR: {'2026-07': 980.25, '2026-08': 1234567.89, '2026-09': 12345.67, '2026-10': 9900.4},
  HUF: {'2026-07': 9900, '2026-08': 12345678, '2026-09': 980000, '2026-10': 99000},
};

test.describe('Home on a phone', () => {
  test.use({
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 390, height: 844},
    hasTouch: true,
  });

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(HOME_NOW);
  });

  for (const width of [320, 390, 1440])
    test(`at ${width}px, also at 150% text, a balance in the millions is shown whole, with smaller cents`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await bankData({accounts: [{balance: '-12345678.90'}]});
      await page.goto('/');
      const balance = home(page).balance;
      await expect(balance).toContainText('-€12,345,678.90');
      const check = async () => {
        const cents = balance.getByText('.90', {exact: true});
        const [size, small] = await cents.evaluate((part) =>
          [part.parentElement!, part].map((text) => parseFloat(getComputedStyle(text).fontSize)),
        );
        expect(small).toBeLessThan(size);
        const [figure, whole] = await cents.evaluate((part) => {
          const text = document.createRange();
          text.selectNodeContents(part.parentElement!);
          const holder = part.closest('a')!.getBoundingClientRect();
          return [text.getBoundingClientRect(), holder].map(({left, right}) => ({left, right}));
        });
        expect(figure.left).toBeGreaterThanOrEqual(whole.left - 1);
        expect(figure.right).toBeLessThanOrEqual(whole.right + 1);
        await expectNoHorizontalOverflow(page);
      };
      await check();
      await atLargeText(page, check);
    });

  for (const width of [320, 390])
    test(`at ${width}px, also at 150% text, nine-digit forint amounts are shown whole all over Home`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.clock.setFixedTime(OCTOBER_NOW);
      for (const bank of lateSavingsHome()) await bankData(inLargeForints(bank));
      await page.goto('/');
      const {figure, phoneBalance, dayByDay, dayTable} = home(page);
      await expect(figure).toHaveText(/^HUF\s\d{2},\d{3},\d{3}(\.\d{2})?$/);
      await expect(phoneBalance).toContainText(/HUF\s\d{3},\d{3},\d{3}/);
      await expectLoaded(page);
      const whole = async () => {
        expect(await brokenAmounts(page)).toEqual([]);
        await expectNoHorizontalOverflow(page);
      };
      const check = async () => {
        await whole();
        await dayByDay.click();
        await expect(dayTable).toBeVisible();
        await whole();
        expect(await sizesPerRow(dayTable)).toEqual([1]);
        await page.keyboard.press('Escape');
        await expect(dayTable).toBeHidden();
      };
      await check();
      await atLargeText(page, check);
    });

  for (const [currency, spent] of Object.entries(MONTHS))
    test(`in ${currency}, the chart keeps its place in every month, whatever its amounts and with or without a usual, also at 150% text`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const data = cashFlowBankData({
        firstMonth: '2026-06',
        spending: (month) => ({HOUSING_AND_UTILITIES: spent[month] ?? 500}),
      });
      for (const account of data.accounts) {
        account.currency = currency;
        for (const row of account.transactions!) row.currency = currency;
      }
      await bankData(data);
      const {spending, figure, chart} = home(page);
      const place = async () =>
        (await boxOf(chart)).y - (await boxOf(spending.getByRole('heading').first())).y;
      for (const width of [320, 390]) {
        await page.setViewportSize({width, height: 844});
        const places = {usual: [] as number[], large: [] as number[]};
        for (const month of Object.keys(spent)) {
          await page.goto(`/?period=${month}-01`);
          await expect(figure).toBeVisible();
          await expectLoaded(page);
          places.usual.push(await place());
          await atLargeText(page, async () => {
            places.large.push(await place());
          });
        }
        for (const [text, all] of Object.entries(places))
          for (const [i, place] of all.entries())
            expect(layoutShifts(all[0], place), `${width}px, ${text} text, month ${i + 1}`).toEqual(
              [],
            );
      }
    });

  for (const {currency, times, width, at, text} of [
    ...[320, 390, 1000].flatMap((width) => [
      {currency: 'EUR', times: 1, width, at: atLargeText, text: '150%'},
      {currency: 'SEK', times: 1100, width, at: atLargeText, text: '150%'},
      {currency: 'SEK', times: 200_000, width, at: atLargeText, text: '150%'},
    ]),
    {currency: 'EUR', times: 1, width: 320, at: atUsualText, text: 'usual'},
    {currency: 'SEK', times: 1100, width: 320, at: atUsualText, text: 'usual'},
  ])
    test(`in ${currency} times ${times} at ${width}px with ${text} text, the chart and what follows it keep their place while another month loads and once it is there`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      const data = cashFlowBankData({firstMonth: '2026-06'});
      for (const account of data.accounts) {
        account.currency = currency;
        for (const row of account.transactions!) {
          row.currency = currency;
          row.amount = (Number(row.amount) * times).toFixed(2);
        }
      }
      await bankData(data);
      await page.setViewportSize({width, height: 844});
      await page.goto('/');
      const {dayByDay, section} = home(page);
      await expect(dayByDay).toBeVisible();
      await expectLoaded(page);
      await at(page, async () => {
        const before = await underTheMonth(page);
        for (const [month, back] of [
          ['October', 1],
          ['August', 2],
        ] as const) {
          const release = await holdRequests(page, SPENDING_PACE);
          try {
            for (let step = 0; step < back; step++) await home(page).previousPeriod.click();
            await expect(dayByDay).toBeHidden();
            await expect(
              section(/^Up to /)
                .getByRole('listitem')
                .first(),
            ).toBeVisible();
            await animationsSettled(page.locator('body'));
            expect(layoutShifts(before, await underTheMonth(page)), `while ${month} loads`).toEqual(
              [],
            );
          } finally {
            release();
          }
          await expect(dayByDay).toBeVisible();
          await expectLoaded(page);
          expect(layoutShifts(before, await underTheMonth(page)), `once ${month} is there`).toEqual(
            [],
          );
        }
      });
    });

  for (const [text, at] of Object.entries({usual: atUsualText, '150%': atLargeText}))
    test(`at 320px with ${text} text, a new account with a long name leaves the chart and what follows it in place as Home loads`, async ({
      page,
      bankData,
    }) => {
      await page.clock.setFixedTime(OCTOBER_NOW);
      await page.setViewportSize({width: 320, height: 844});
      const [current] = lateSavingsHome();
      current.accounts.push({
        name: 'A. Example',
        details: 'Example Joint Household Current Account for Rent and Utilities',
        transactionsFetchedThrough: current.accounts[0].transactionsFetchedThrough,
        transactions: [toCategorize('2026-10-13', '-3.00', 'Example Kiosk')],
      });
      await bankData(current);
      const release = await holdRequests(page, SPENDING_PACE);
      const {dayByDay, delta, section} = home(page);
      try {
        const coverage = page.waitForResponse(/\/bank-connections\/coverage/);
        await page.goto('/');
        await coverage;
        await expect(section('By category')).toBeVisible();
        await at(page, async () => {
          const loading = await underTheMonth(page);
          await expect(dayByDay).toBeHidden();
          release();
          await expect(dayByDay).toBeVisible();
          await expect(delta).toContainText('Rent and Utilities counts from 13 Oct');
          await expectLoaded(page);
          expect(layoutShifts(loading, await underTheMonth(page))).toEqual([]);
        });
      } finally {
        release();
      }
    });

  test('fits the screen, and the balance leaves out a hidden account and keeps its date whole at 150% text', async ({
    page,
    bankData,
  }) => {
    const data = homeBankData();
    data.accounts.push({name: 'Example Hidden Account', balance: '900.00', hidden: true});
    await bankData(data);
    await page.goto('/');
    await expect(home(page).figure).toHaveText('€1,200.00');
    await expect(home(page).balance).toContainText('1 account · 5 Nov€24,300');
    await expectLoaded(page.getByRole('main'));
    await expectNoHorizontalOverflow(page);
    await page.setViewportSize({width: 320, height: 844});
    await atLargeText(page, async () => {
      const date = home(page)
        .phoneBalance.getByText(/·\s5\sNov$/)
        .last();
      const [room, words] = await date.evaluate((el) => [el.clientWidth, el.scrollWidth]);
      expect(words).toBeLessThanOrEqual(room);
      const [dateBox, button] = [await boxOf(date), await boxOf(home(page).phoneBalance)];
      expect(dateBox.x + dateBox.width).toBeLessThanOrEqual(button.x + button.width);
      await expectNoHorizontalOverflow(page);
    });
  });

  async function openWaitingHome(
    page: Page,
    bankData: (data: TestBankDataRequest) => Promise<unknown>,
  ) {
    await bankData({
      syncedAt: '2026-11-05T11:00:00.000Z',
      accounts: [
        {
          transactions: [
            toCategorize('2026-11-02', '-12.00', 'Example Kiosk'),
            toCategorize('2026-11-03', '-8.00', 'Example Bakery'),
          ],
        },
      ],
    });
    for (const part of waitingToCategorize()) await bankData(part);
    await page.goto('/');
    return home(page)
      .section('Needs you')
      .getByRole('listitem')
      .filter({hasText: 'will be categorized'});
  }

  test('Needs you says how many transactions wait to be categorized and from which day, and opens them', async ({
    page,
    bankData,
  }) => {
    const waiting = await openWaitingHome(page, bankData);
    for (const width of [390, 1440]) {
      await page.setViewportSize({width, height: 844});
      await expect(waiting).toContainText('1,240 transactions will be categorized from 3 Dec');
      await expect(waiting).toContainText('You can choose their categories yourself now');
      await expectNoHorizontalOverflow(page);
    }
    await waiting.getByRole('link', {name: 'Show'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
  });

  test('the note about waiting transactions stays closed after a reload', async ({
    page,
    bankData,
  }) => {
    const waiting = await openWaitingHome(page, bankData);
    await waiting.getByRole('button', {name: 'Close'}).click();
    await expect(waiting).toHaveCount(0);
    await page.reload();
    await expect(home(page).section('Needs you')).toContainText('2 uncategorized');
    await expect(waiting).toHaveCount(0);
  });

  test('Needs you offers to choose the category of the one transaction that waits', async ({
    page,
    bankData,
  }) => {
    await bankData({
      syncedAt: '2026-11-05T11:00:00.000Z',
      accounts: [
        {
          transactions: [
            {
              amount: '-1.00',
              bookingDate: '2026-11-04',
              counterpartyName: 'Example Shop',
              categoryStatus: 'PENDING',
              categoryWaitingUntil: '2026-12-03',
            },
          ],
        },
      ],
    });
    await page.goto('/');
    const waiting = home(page)
      .section('Needs you')
      .getByRole('listitem')
      .filter({hasText: 'will be categorized'});
    await expect(waiting).toContainText('1 transaction will be categorized from 3 Dec');
    await expect(waiting).toContainText('You can choose its category yourself now');
  });
});
