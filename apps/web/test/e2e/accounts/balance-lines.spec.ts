import type {Locator, Page} from '@playwright/test';
import type {
  BankBalanceTrend,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO, startOfMonth, subDays, subMonths} from 'date-fns';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {errorReply, holdRequests, mockBankRefresh} from '../../utils/api-mocks';
import {animationsSettled, atLargeText, boxOf, layoutShifts, unevenWords} from '../../utils/layout';
import {expectDotWhereFaintStarts, linesUnderPin, themeColour} from '../../utils/panel-chart';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {startMonthOn} from '../../utils/trends';

const BANK = 'Example Bank';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;
const iso = (date: Date) => format(date, 'yyyy-MM-dd');
const euros = (amount: number) =>
  new Intl.NumberFormat('en-US', {style: 'currency', currency: 'EUR'}).format(amount);
const FAILED = "Couldn't load your earlier balances";
const shortLabel = (date: string, now: Date) => {
  const day = parseISO(date);
  return format(day, day.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy');
};

const monthStarts = (count: number, amount: string): TestBankTransactionInput[] =>
  Array.from({length: count}, (_, index) => ({
    amount,
    bookingDate: iso(startOfMonth(subMonths(new Date(), count - 1 - index))),
  }));

function trendReplies(page: Page) {
  const replies: {interval: string; from: string; trend: BankBalanceTrend}[] = [];
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (url.origin !== API_URL || url.pathname !== '/bank-transactions/balance-trend') return;
    if (!response.ok()) return;
    replies.push({
      interval: url.searchParams.get('interval')!,
      from: url.searchParams.get('from')!,
      trend: (await response.json()) as BankBalanceTrend,
    });
  });
  return replies;
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

const STEADY = {balance: '12110.00', transactions: monthStarts(21, '10.00')};
const ONE_LARGE_CHANGE = {
  balance: '30.00',
  transactions: [
    ...monthStarts(21, '10.00'),
    {amount: '-1480.00', bookingDate: iso(startOfMonth(subMonths(new Date(), 5)))},
  ],
};

async function totalBalanceLine(page: Page, bankData: BankData, width = 1280, money = STEADY) {
  await page.setViewportSize({width, height: 900});
  await bankData({
    bankName: BANK,
    accounts: [
      {name: 'Example Hidden', balance: '5.00', hidden: true},
      {
        name: 'Example Checking',
        transactionsFetchedThrough: iso(new Date()),
        ...money,
      },
    ],
  });
  const replies = trendReplies(page);
  const accounts = accountsPage(page);
  const {total} = accounts;
  return {
    accounts,
    total,
    replies,
    headline: accounts.totalFigure,
    label: accounts.readLabel(total),
    note: accounts.balanceNote(total),
    chart: accounts.balanceLine(total),
    range: accounts.balanceRange(total),
    latest: () => replies[replies.length - 1],
    now: new Date(),
  };
}

for (const width of [390, 1280])
  test(`at ${width}px the total balance line spans a year on a fitted scale, reads a month end by mouse and by keys without moving anything, and keeps it in the address`, async ({
    page,
    bankData,
  }) => {
    const {accounts, total, replies, headline, label, note, chart, range, latest, now} =
      await totalBalanceLine(page, bankData, width);
    const places = () => Promise.all([boxOf(total), boxOf(chart), boxOf(range)]);
    const shown = () => Promise.all([label.textContent(), headline.textContent()]);
    await page.goto('/accounts');

    await expect(range.getByRole('tab', {name: '1 year'})).toHaveAttribute('aria-selected', 'true');
    await expect(chart).toHaveAttribute('aria-valuemax', '12');
    await expect.poll(() => replies.map(({interval}) => interval)).toContain('month');
    const {periods} = latest().trend;
    const ends = periods.map(({end}) => shortLabel(end, now));
    await expect(note).toHaveText(`€110.00 more than on ${ends[0]}`);
    await expect(total.getByText('€12,000', {exact: true})).toBeVisible();
    await expect(total.getByText('€0', {exact: true})).toHaveCount(0);
    await expect.poll(shown).toEqual(['Total balance', '€12,110.00']);

    const atRest = await places();
    const box = await boxOf(chart);
    await page.mouse.move(box.x + (box.width * 5) / 11, box.y + box.height / 2);
    await expect
      .poll(shown)
      .toEqual([`Total balance on ${ends[5]}`, euros(Number(periods[5].total))]);
    expect(await places()).toEqual(atRest);
    await page.mouse.move(0, 0);
    await expect.poll(shown).toEqual(['Total balance', '€12,110.00']);

    const requests = replies.length;
    const entries = await page.evaluate(() => history.length);
    await chart.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await expect(label).toHaveText(`Total balance on ${ends[1]}`);
    await expect(page).toHaveURL(new RegExp(`/accounts\\?day=${periods[1].end}$`));
    expect(await places()).toEqual(atRest);
    await page.keyboard.press('End');
    await expect(label).toHaveText(`Total balance on ${ends[11]}`);
    await expect(page).toHaveURL(new RegExp(`/accounts\\?day=${periods[11].end}$`));
    await page.keyboard.press('Escape');
    await expect(label).toHaveText('Total balance');
    await expect(page).toHaveURL(/\/accounts$/);
    expect(await page.evaluate(() => history.length)).toBe(entries);
    expect(replies).toHaveLength(requests);
    await expect(accounts.transactionsOf(total)).toHaveText(/ so far/);
  });

for (const {startDay, width, money = STEADY} of [
  {startDay: 1, width: 390},
  {startDay: 25, width: 430},
  {startDay: 1, width: 375, money: ONE_LARGE_CHANGE},
])
  test(`at ${width}px with 150% text, months from day ${startDay} and €${money.balance} now, the range buttons stay where they are while the line loads and as months are read, over a year and over all time`, async ({
    page,
    bankData,
  }) => {
    const {label, chart, range} = await totalBalanceLine(page, bankData, width, money);
    await startMonthOn(page, startDay);
    const release = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`);
    await page.goto('/accounts');
    await expect(label).toBeVisible();
    await atLargeText(page, async () => {
      const loading = await boxOf(range);
      release();
      await expect(chart).toBeVisible();
      const places = [await boxOf(range)];
      const readMonths = async (count: number) => {
        await chart.focus();
        for (const key of ['Home', ...Array.from({length: count - 1}, () => 'ArrowRight')]) {
          await page.keyboard.press(key);
          await expect(label).toHaveText(/ on /);
          places.push(await boxOf(range));
          expect(await linesUnderPin(chart), key).toBe(0);
        }
      };
      await readMonths(12);
      for (const name of ['3 months', '1 year', 'All time']) {
        const tab = range.getByRole('tab', {name});
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expect(chart).toBeVisible();
        places.push(await boxOf(range));
      }
      await readMonths(20);
      for (const place of places) expect(layoutShifts(loading, place)).toEqual([]);
    });
  });

test("an import that ends the total's line early is named under it with its last day, with an old account in a list of both, and what is below keeps its place while the line loads", async ({
  page,
  bankData,
}) => {
  const {accounts, total, chart, now} = await totalBalanceLine(page, bankData, 390);
  const lastDay = iso(subDays(now, 20));
  await bankData({
    statementFiles: true,
    accounts: [
      {
        name: 'Example Card',
        balance: '-40.00',
        transactionsFetchedThrough: lastDay,
        transactions: monthStarts(6, '-5.00').filter(({bookingDate}) => bookingDate! <= lastDay),
      },
    ],
  });
  const release = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`);
  const releaseCovered = await holdRequests(page, `${API_URL}/bank-connections/coverage?**`);
  try {
    const lineAsked = page.waitForRequest(/\/balance-trend\?/);
    await page.goto('/accounts');
    await lineAsked;
    await expect(accounts.loading).toBeVisible();
    releaseCovered();
    await expect(accounts.bank(BANK)).toBeVisible();
    const places = () => Promise.all([boxOf(total), boxOf(accounts.bank(BANK))]);
    const loading = await places();
    release();
    await expect(chart).toBeVisible();
    const late = total
      .getByRole('paragraph')
      .filter({hasText: `Example Card has no data after ${shortLabel(lastDay, now)}`});
    await expect(late).toBeVisible();
    await expect(late.locator('svg').first()).toHaveCSS(
      'color',
      await themeColour(page, 'attention'),
    );
    expect(await places()).toEqual(loading);
  } finally {
    releaseCovered();
    release();
  }
  const longAgo = iso(subDays(now, 60));
  await bankData({
    statementFiles: true,
    accounts: [{name: 'Example Old Card', transactionsFetchedThrough: longAgo, transactions: []}],
  });
  await page.reload();
  await total.getByRole('button', {name: '2 accounts have no recent data'}).click();
  const list = page.getByRole('dialog', {name: '2 accounts have no recent data'});
  await expect(list.getByRole('heading', {level: 3})).toHaveText([
    `Your totals stop at ${shortLabel(lastDay, now)}`,
    'No data for over a month',
  ]);
  await expect(list.getByRole('listitem')).toHaveText([/^Example Card/, /^Example Old Card/]);
  await expect(list.getByRole('button', {name: /^Leave/})).toHaveCount(0);
});

test('two accounts whose statements ended half a year ago are listed under the total in every range, also where no balance is known', async ({
  page,
  bankData,
}) => {
  const lastDay = iso(subDays(new Date(), 180));
  await bankData({
    statementFiles: true,
    accounts: ['Example Card', 'Example Savings'].map((name) => ({
      name,
      balance: '100.00',
      transactionsFetchedThrough: lastDay,
      transactions: [{amount: '10.00', bookingDate: iso(subDays(parseISO(lastDay), 30))}],
    })),
  });
  const {total, balanceRange} = accountsPage(page);
  const line = total.getByRole('button', {name: '2 accounts have no recent data'});
  await page.goto('/accounts');
  await expect(line).toBeVisible();
  for (const name of ['3 months', 'All time', '1 year']) {
    const tab = balanceRange(total).getByRole('tab', {name});
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(line).toBeVisible();
  }
  await balanceRange(total).getByRole('tab', {name: '3 months'}).click();
  await line.click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveText([
    /^Example Card/,
    /^Example Savings/,
  ]);
});

test('a read month opens its transactions from the line and from the table, and Back returns to the same month and place', async ({
  page,
  bankData,
}) => {
  const {accounts, total, label, chart, latest, now} = await totalBalanceLine(page, bankData);
  await page.goto('/accounts');
  await chart.focus();
  await page.keyboard.press('Home');
  const {periods} = latest().trend;
  const first = shortLabel(periods[0].end, now);
  await expect(label).toHaveText(`Total balance on ${first}`);
  const opened = () => {
    const {searchParams} = new URL(page.url());
    return Object.fromEntries(
      [...searchParams].map(([key, value]) => [key, JSON.parse(value) as unknown]),
    );
  };

  await accounts.transactionsOf(total).click();
  await expect(page).toHaveURL(/\/transactions\?/);
  expect(opened()).toEqual({date: {from: periods[0].start, to: periods[0].end}});
  await page.goBack();
  await expect(label).toHaveText(`Total balance on ${first}`);
  await expect(accounts.transactionsOf(total)).toBeFocused();

  await accounts.openTable(total).click();
  const rows = accounts.balanceTable.getByRole('row');
  await expect(rows).toHaveCount(13);
  await expect(rows.last()).toHaveText(`${first}${euros(Number(periods[0].total))}`);
  await expect(rows.nth(11)).toContainText('+€10.00');
  await rows.nth(11).getByRole('link').click();
  await expect(page).toHaveURL(/\/transactions\?/);
  expect(opened()).toEqual({date: {from: periods[1].start, to: periods[1].end}});
  await page.goBack();
  await expect(label).toHaveText(`Total balance on ${shortLabel(periods[1].end, now)}`);
  await expect(accounts.openTable(total)).toBeFocused();
});

test('a picked range goes in the address and draws the line by day for 3 months and by month for All time, and 1 year clears it', async ({
  page,
  bankData,
}) => {
  const {accounts, note, chart, range, latest, now} = await totalBalanceLine(page, bankData);
  await page.goto('/accounts');
  await expect(chart).toHaveAttribute('aria-valuemax', '12');
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/\?day=/);

  await range.getByRole('tab', {name: '3 months'}).click();
  await expect(page).toHaveURL(/\/accounts\?range=3m$/);
  await expect.poll(() => latest().interval).toBe('day');
  const days = latest().trend.periods.length;
  expect(days).toBeGreaterThan(88);
  await expect(chart).toHaveAttribute('aria-valuemax', String(days));
  await expect(note).toContainText(`than on ${shortLabel(latest().from, now)}`);
  expect(await unevenWords(note)).toEqual([]);

  await range.getByRole('tab', {name: 'All time'}).click();
  await expect(page).toHaveURL(/\/accounts\?range=all$/);
  await expect(chart).toHaveAttribute('aria-valuemax', '21');
  await expect.poll(() => latest().interval).toBe('month');
  await expect(note).toContainText(
    `€200.00 more than on ${shortLabel(latest().trend.periods[0].end, now)}`,
  );

  await range.getByRole('tab', {name: '1 year'}).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(chart).toHaveAttribute('aria-valuemax', '12');

  const sentenceToLine = async (scope: Locator) =>
    Math.round(
      (await boxOf(accounts.balanceLine(scope))).y - (await boxOf(accounts.balanceNote(scope))).y,
    );
  await accounts.account('Example Checking').click();
  const ownLine = accounts.balanceLine(accounts.panel);
  await expect(ownLine).toHaveAttribute('aria-valuemax', '12');
  await animationsSettled(accounts.panel);
  expect(await sentenceToLine(accounts.panel)).toBe(await sentenceToLine(accounts.total));

  await page.setViewportSize({width: 430, height: 900});
  await expect(ownLine).toHaveAttribute('aria-valuemax', '12');
  await atLargeText(page, async () => {
    await animationsSettled(accounts.panel);
    const sentence = await boxOf(accounts.balanceNote(accounts.panel));
    expect((await boxOf(ownLine)).y).toBeCloseTo(sentence.y + sentence.height, 0);
  });
});

test('a failed read of the line says so in its place while the total and the accounts stay where they are, and Try again draws it', async ({
  page,
  bankData,
}) => {
  const {accounts, total, headline, chart, range} = await totalBalanceLine(page, bankData, 390);
  const trend = `${API_URL}/bank-transactions/balance-trend?**`;
  await errorReply(page, trend, {status: 404});
  await page.goto('/accounts');
  await expect(total.getByRole('alert')).toContainText(FAILED);
  await expect(headline).toHaveText('€12,110.00');
  const places = () =>
    Promise.all([boxOf(total), boxOf(range), boxOf(accounts.account('Example Checking'))]);
  const failed = await places();
  await page.unroute(trend);
  await total.getByRole('button', {name: 'Try again'}).click();
  await expect(chart).toBeVisible();
  expect(await places()).toEqual(failed);
});

test.describe('in a fixed time zone', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test('the total counts its change from the first point that holds every account’s money, while its line keeps the earlier points', async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-13T10:00:00Z'));
    const checking = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '5200.00',
          transactionsFetchedThrough: '2026-12-13',
          transactions: [
            {amount: '5000.00', bookingDate: '2026-01-15'},
            {amount: '200.00', bookingDate: '2026-12-01'},
          ],
        },
      ],
    });
    const savings = (opening: string) =>
      bankData({
        bankName: 'Example Savings Bank',
        accounts: [
          {
            name: 'Example Savings',
            balance: '10000.00',
            transactionsFetchedThrough: '2026-12-13',
            transactions: [{amount: opening, bookingDate: '2026-09-15'}],
          },
        ],
      });
    const fromStart = await savings('10000.00');
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const {total} = accounts;
    const note = accounts.balanceNote(total);
    const chart = accounts.balanceLine(total);
    const range = accounts.balanceRange(total);
    await expect(note).toContainText('€10,200.00 more than on 31 Jan');

    const removed = await page.request.delete(
      `${API_URL}/bank-connections/${fromStart.connectionId}`,
      {data: {confirmation: 'DELETE'}, headers: APP_ORIGIN_HEADERS},
    );
    expect(removed.ok()).toBe(true);
    await savings('50.00');
    await page.reload();
    await expect(note).toContainText('€200.00 more than on 30 Sep');
    await expect(chart).toHaveAttribute('aria-valuemax', '12');
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(accounts.totalFigure).toHaveText('€5,000.00');
    await expect(note).toHaveCount(0);
    await page.keyboard.press('Escape');

    await range.getByRole('tab', {name: '3 months'}).click();
    await expect(note).toContainText('€200.00 more than on 15 Sep');
    await range.getByRole('tab', {name: '1 year'}).click();
    await expect(note).toContainText('€200.00 more than on 30 Sep');

    await page.goto(`/accounts?accountId=${checking.bankAccounts[0].id}`);
    await expect(accounts.balanceNote(accounts.panel)).toContainText('€200.00 more than on 31 Jan');

    await bankData({
      bankName: 'Example Third Bank',
      accounts: [
        {
          name: 'Example Pocket',
          balance: '100.00',
          transactionsFetchedThrough: '2026-12-13',
          transactions: [{amount: '50.00', bookingDate: '2026-12-13'}],
        },
      ],
    });
    await page.goto('/accounts');
    await expect(chart).toHaveAttribute('aria-valuemax', '12');
    await expect(accounts.totalFigure).toHaveText('€15,300.00');
    await expect(note).toHaveCount(0);
  });

  test("while an import holds the total's line back, the figure and its change are today's, the line goes on faint to it from the last day both cover, and a later day reads that day", async ({
    page,
    bankData,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-13T10:00:00Z'));
    await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '5200.00',
          transactionsFetchedThrough: '2026-12-13',
          transactions: [
            {amount: '5000.00', bookingDate: '2026-01-15'},
            {amount: '200.00', bookingDate: '2026-12-12'},
          ],
        },
      ],
    });
    await bankData({
      statementFiles: true,
      accounts: [
        {
          name: 'Example Card',
          balance: '100.00',
          transactionsFetchedThrough: '2026-12-05',
          transactions: [{amount: '100.00', bookingDate: '2026-01-10'}],
        },
      ],
    });
    await page.goto('/accounts');
    const {balanceLine, balanceNote, balanceTable, openTable, readLabel, total, totalFigure} =
      accountsPage(page);
    await expect(totalFigure).toHaveText('€5,300.00');
    await expect(balanceNote(total)).toContainText('€200.00 more than on 31 Jan');
    const line = balanceLine(total);
    await animationsSettled(line);
    await expect(line).toHaveAttribute('aria-valuetext', /^5 December, total balance €5,100\.00/);
    await expect(line.getByText('5 Dec', {exact: true})).toBeVisible();
    await expectDotWhereFaintStarts(line);
    await line.focus();
    await page.keyboard.press('ArrowRight');
    await expect(line).toHaveAttribute('aria-valuetext', '13 December, no data after 5 December');
    await expect(readLabel(total)).toHaveText('Total balance on 5 Dec');
    await expect(totalFigure).toHaveText('€5,100.00');
    await expect(balanceNote(total)).toHaveText('No data after 5 Dec');
    await openTable(total).click();
    await expect(balanceTable.getByRole('row').nth(1)).toHaveText(/^13 Dec so farNo data$/);
    await expect(balanceTable.getByRole('row').nth(2)).toHaveText(/^5 Dec so far€5,100\.00/);
  });

  test("when the owner's months start on the 15th, the total and an account end their months on the 14th, over a year and over all time", async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    await page.clock.setFixedTime(new Date('2026-12-20T10:00:00Z'));
    const {bankAccounts} = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '900.00',
          transactionsFetchedThrough: '2026-12-20',
          transactions: [
            {amount: '500.00', bookingDate: '2025-06-01'},
            {amount: '400.00', bookingDate: '2026-12-14'},
          ],
        },
      ],
    });
    await startMonthOn(page, 15);
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    const {total, panel, balanceLine, balanceRange, readLabel} = accountsPage(page);
    for (const [part, label] of [
      [total, 'Total balance on 14 Dec'],
      [panel, 'Balance on 14 Dec'],
    ] as const) {
      const line = balanceLine(part);
      await expect(line).toHaveAttribute('aria-valuemax', '12');
      await line.focus();
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      await expect(readLabel(part)).toHaveText(label);
      await balanceRange(part).getByRole('tab', {name: 'All time'}).click();
      await expect(line).toHaveAttribute('aria-valuemax', '20');
    }
    await balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
    await expect(balanceLine(panel)).toHaveAccessibleName('Balance at the end of each day');
    await expect(balanceLine(total)).toHaveAttribute('aria-valuemax', '20');
  });

  test("an account's panel draws and reads out its balance line in the account's own currency, over a range of its own and through its own last day", async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    expect((await chooseCurrencyElsewhere(page, 'EUR')).status()).toBe(200);
    const {bankAccounts} = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Pound Account',
          currency: 'GBP',
          balance: '2550.00',
          transactionsFetchedThrough: iso(new Date()),
          transactions: monthStarts(12, '50.00'),
        },
      ],
    });
    await bankData({
      statementFiles: true,
      accounts: [
        {
          name: 'Example Card',
          balance: '10.00',
          transactionsFetchedThrough: iso(subDays(new Date(), 10)),
          transactions: [{amount: '10.00', bookingDate: iso(subDays(new Date(), 40))}],
        },
      ],
    });
    const dayRequests: {from: string; to: string}[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      const isOwnLine = [...url.searchParams.values()].includes(bankAccounts[0].id);
      if (
        isOwnLine &&
        url.pathname.endsWith('/balance-trend') &&
        url.searchParams.get('interval') === 'day'
      )
        dayRequests.push({from: url.searchParams.get('from')!, to: url.searchParams.get('to')!});
    });
    await page.clock.setFixedTime(new Date());
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const headline = accounts.panelBalance;
    const note = accounts.balanceNote(panel);
    const chart = accounts.balanceLine(panel);
    await expect(headline).toHaveText('£2,550.00');
    await expect(note).toContainText(/£550\.00 more than on /);
    await expect(chart).toHaveAttribute(
      'aria-valuetext',
      new RegExp(`^${format(new Date(), 'd MMMM')}, balance £2,550\\.00, on .* £2,000\\.00$`),
    );
    await expect(panel.getByText('£2,000', {exact: true})).toBeVisible();
    await animationsSettled(panel);
    const box = await boxOf(chart);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(accounts.readLabel(panel)).toHaveText(/^Balance on \d/);
    await expect(headline).toHaveText(/^£2,[0-9]{3}\.00$/);
    await expect(headline).not.toHaveText('£2,550.00');
    expect(await boxOf(chart)).toEqual(box);
    await page.mouse.move(0, 0);
    await expect(headline).toHaveText('£2,550.00');

    const panelThreeMonths = accounts.balanceRange(panel).getByRole('tab', {name: '3 months'});
    await panelThreeMonths.click();
    await expect(panelThreeMonths).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${bankAccounts[0].id}$`));
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    const today = await page.evaluate(() => new Date().toLocaleDateString('sv'));
    expect(dayRequests).toEqual([
      {from: format(addDays(addMonths(parseISO(today), -3), 1), 'yyyy-MM-dd'), to: today},
    ]);
  });
});

for (const {width, before, starts, lines} of [
  {width: 390, before: [70, 80], starts: 'before the gap', lines: 2},
  {width: 1440, before: [100, 110], starts: 'in the gap', lines: 1},
])
  test(`at ${width} px, the total and an account say on a day between two statements that no balance is known, with a range that starts ${starts}`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    const daysAgo = (days: number) => iso(subDays(new Date(), days));
    const file = (name: string, opening: string, closing: string, days: number[]) =>
      statementFile(
        name,
        camt053({
          opening,
          closing,
          entries: days.map((day) => ({
            amount: '-10.00',
            day: daysAgo(day),
            info: 'Example Shop',
          })),
        }),
      );
    const {accounts: imported} = await importStatements(page.request, [
      file('before.xml', '920.00', '900.00', before),
      file('after.xml', '2420.00', '2400.00', [2, 12]),
    ]);
    const accounts = accountsPage(page);

    for (const [address, part] of [
      ['/accounts', accounts.total],
      [`/accounts?accountId=${imported[0].id}`, accounts.panel],
    ] as const) {
      await page.goto(address);
      await animationsSettled(accounts.balanceLine(part));
      await accounts.balanceRange(part).getByRole('tab', {name: '3 months'}).click();
      await expect(accounts.balanceLine(part)).toHaveAccessibleName(/ at the end of each day$/);
      await animationsSettled(accounts.balanceLine(part));
      const box = await boxOf(accounts.balanceLine(part));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(accounts.balanceNote(part)).toHaveText(/^No balance known for \d/);
      await expect(accounts.balanceLine(part).locator('[data-chart-line]')).toHaveCount(lines);
      await expect(accounts.balanceLine(part).locator('[data-chart-missing]')).toHaveCount(1);
    }
  });

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

  test("an imported card's balance line keeps zero in view and runs faint past its last covered day, and a tap reads a point in the headline, with a link to its transactions a table whose Escape leaves the sheet open, and Back returning to the same day and range", async ({
    page,
    bankData,
  }) => {
    const now = new Date();
    const coveredDay = iso(subDays(now, 70));
    await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '100.00',
          transactionsFetchedThrough: iso(now),
          transactions: [{amount: '100.00', bookingDate: iso(subMonths(now, 12))}],
        },
      ],
    });
    const {bankAccounts} = await bankData({
      statementFiles: true,
      accounts: [
        {
          name: 'Example Pocket',
          balance: '-600.00',
          transactionsFetchedThrough: coveredDay,
          transactions: monthStarts(12, '400.00').filter(
            ({bookingDate}) => bookingDate! <= coveredDay,
          ),
        },
      ],
    });
    const accountId = bankAccounts[0].id;
    await page.goto(`/accounts?accountId=${accountId}`);
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const chart = accounts.balanceLine(panel);

    await expect(chart.locator('[data-chart-line]')).toHaveCount(1);
    const faint = await chart
      .locator('[data-chart-carried]')
      .evaluate(
        (part) => Number(part.getAttribute('x')) / part.closest('svg')!.viewBox.baseVal.width,
      );
    expect(faint).toBeGreaterThan(0.6);
    expect(faint).toBeLessThan(0.95);
    const plot = await boxOf(chart);
    const coveredLabel = shortLabel(coveredDay, now);
    await expect(panel.getByText('€0', {exact: true})).toBeVisible();

    const url = page.url();
    const headline = accounts.panelBalance;
    const note = accounts.balanceNote(panel);
    const today = await headline.textContent();
    await page.touchscreen.tap(plot.x + plot.width * 0.95, plot.y + plot.height / 2);
    await expect(note).toHaveText(`No data after ${coveredLabel}`);
    await expect(headline).toHaveText(euros(-600));
    await expect(page).toHaveURL(url);
    await panel.getByRole('button', {name: 'Reset'}).tap();
    await expect(headline).toHaveText(today!);
    await expect(note).toContainText(' than on ');

    await accounts.openTable(panel).tap();
    await expect(accounts.balanceTable).toBeVisible();
    await expect(accounts.balanceTable.getByRole('row').nth(1)).toHaveText(/so farNo data$/);
    await page.keyboard.press('Escape');
    await expect(accounts.balanceTable).toBeHidden();
    await expect(panel).toBeVisible();

    await accounts.balanceRange(panel).getByRole('tab', {name: '3 months'}).tap();
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await animationsSettled(chart);
    await chart.focus();
    await page.keyboard.press('Home');
    const read = accounts.readLabel(panel);
    await expect(read).toHaveText(/^Balance on \d/);
    const picked = (await read.textContent())!;
    await accounts.transactionsOf(panel).tap();
    await expect(page).toHaveURL(/\/transactions\?/);
    expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(
      JSON.stringify([accountId]),
    );
    await page.goBack();
    await expect(read).toHaveText(picked);
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await expect(page).toHaveURL(url);
  });

  test("Escape while a point of an account's line is read goes back to today's balance, and closes the sheet when none is", async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({
      bankName: BANK,
      accounts: [
        {
          name: 'Example Checking',
          balance: '100.00',
          transactionsFetchedThrough: iso(new Date()),
          transactions: monthStarts(6, '10.00'),
        },
      ],
    });
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const read = accounts.readLabel(panel);
    await accounts.balanceLine(panel).focus();
    await page.keyboard.press('Home');
    await expect(read).toHaveText(/^Balance on \d/);
    await page.keyboard.press('Escape');
    await expect(read).toHaveText('Balance');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
});
