import type {Page} from '@playwright/test';

import {
  OCTOBER_NOW,
  cashFlowBankData,
  lateSavingsHome,
  oldAndNewAccountsHome,
  paid,
  shortHistoryHome,
} from '../../data/home-bank-data.data';
import {withRows} from '../../data/spending-bank-data.data';
import {expect, home, sidebar, test, transactionList, transactionRow} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  firstWordTop,
  layoutShifts,
  pressableHeight,
  unevenWords,
  visibleText,
  wordsUnder,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {spent} from '../../utils/trends';

const spentSummary = (page: Page) => transactionList(page).summary;
const listed = (page: Page, name: string) => transactionRow(page, name).root;
const opened = (page: Page) => new URL(page.url()).searchParams;

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
});

for (const {device, viewport} of [
  {device: 'phone', viewport: {width: 390, height: 844}},
  {device: 'desktop', viewport: {width: 1280, height: 900}},
])
  test.describe(`on a ${device}, with a savings account whose data ends early`, () => {
    test.use({viewport});

    test.beforeEach(async ({page, bankData}) => {
      for (const bank of lateSavingsHome()) await bankData(bank);
      await page.goto('/');
    });

    const leaveOutSavings = (page: Page) =>
      home(page).heldBack.getByRole('button', {name: 'Leave out Savings'});

    async function readCurrentAccount(page: Page) {
      await leaveOutSavings(page).click();
      await expect(home(page).figure).toHaveText('€1,109.09');
    }

    test('names the late account and leaves it out, and Back and Forward keep the focus', async ({
      page,
    }) => {
      const {chart, chosenAccounts, delta, figure, heldBack, scopeBand} = home(page);
      await expect(heldBack).toHaveText('Savings has no data after 2 Oct Leave out Savings');
      await expect(figure).toHaveText('€965.00');
      await expect(delta).toHaveText('€15.00 more than usual Usual by 2 Oct €950.00');
      await expectAccessible(page);

      const heading = home(page).spending.getByRole('heading', {name: 'Spending'});
      const places = async () => [(await boxOf(heading)).y, (await boxOf(chart)).y];
      await expectLoaded(page);
      const before = await places();
      await leaveOutSavings(page).click();
      await expect(scopeBand).toHaveText('Current account');
      await expect(figure).toHaveText('€1,109.09');
      await expectLoaded(page);
      expect(layoutShifts(before, await places())).toEqual([]);
      await expect(chosenAccounts).toBeFocused();
      await page.goBack();
      await expect(leaveOutSavings(page)).toBeFocused();
      await page.goForward();
      await expect(chosenAccounts).toBeFocused();
      await expect(figure).toHaveText('€1,109.09');
      await expect(chart).toHaveAttribute(
        'aria-valuetext',
        '14 October, €1,109.09 spent, usual €1,094.05',
      );
    });

    test('reads any day against the usual by then, a refund day and a day without data', async ({
      page,
    }) => {
      await readCurrentAccount(page);
      const {chart, delta, figure, onlyDay, pickedReading} = home(page);
      await chart.focus();
      await page.keyboard.press('Home');
      await expect(delta).toHaveText('Same as usual Usual by 1 Oct €950.00');
      for (let day = 1; day < 4; day++) await page.keyboard.press('ArrowRight');
      await expect(delta).toHaveText('€41.20 more than usual Usual by 4 Oct €950.00');
      await page.keyboard.press('ArrowRight');
      await expect(chart).toHaveAttribute(
        'aria-valuetext',
        '5 October, €1,011.20 spent, usual €1,012.38',
      );
      await expect(figure).toHaveText('€1,011.20');
      await expect(delta).toHaveText('€1.18 less than usual Usual by 5 Oct €1,012.38');

      await page.keyboard.press('End');
      await expect(chart).toHaveAttribute('aria-valuetext', '19 October, no data');
      await expect.poll(() => visibleText(pickedReading)).not.toContain('€');
      await expect(delta).toHaveText('No data for 19 October');

      for (let day = 19; day > 12; day--) await page.keyboard.press('ArrowLeft');
      await expect(onlyDay).toHaveText('On 12 Oct: -€15.00');
      await onlyDay.click();
      await expect(page).toHaveURL(/\/transactions\?/);
      expect(JSON.parse(opened(page).get('date')!)).toEqual({
        from: '2026-10-12',
        to: '2026-10-12',
      });
      await expect(spentSummary(page)).toContainText('-€15.00');

      await page.goBack();
      await expect(onlyDay).toHaveText('On 12 Oct: -€15.00');
      await home(page)
        .spending.getByRole('link', {name: /^Income/})
        .click();
      await expect(page).toHaveURL(/\/transactions\?/);
      await page.goBack();
      await expect(onlyDay).toHaveText('On 12 Oct: -€15.00');
    });

    test('Back from another month returns to the picked day', async ({page}) => {
      await readCurrentAccount(page);
      const {chart, delta, periodButton, previousPeriod} = home(page);
      await chart.focus();
      await page.keyboard.press('Home');
      await expect(delta).toHaveText('Same as usual Usual by 1 Oct €950.00');
      await previousPeriod.click();
      await expect(periodButton).toHaveText(/^Sep(tember)? 2026$/);
      await expect(page).toHaveURL(/[?&]period=/);
      await expect(chart).not.toHaveAttribute('aria-valuetext', /^1 October/);
      await page.goBack();
      await expect(chart).toHaveAttribute('aria-valuetext', /^1 October/);
    });

    test('Day by day lists every day from the newest, opens the transactions behind a figure, and Back reads that day', async ({
      page,
    }) => {
      await readCurrentAccount(page);
      const history = await page.evaluate(() => window.history.length);
      const {chart, dayByDay, dayTable} = home(page);
      await dayByDay.click();
      const row = (day: string) => dayTable.getByRole('row', {name: new RegExp(`^${day} `)});
      await expect(dayTable.getByRole('columnheader')).toHaveText([
        'Day',
        'Spent',
        'Total so far',
        'Usual by then',
      ]);
      await expect(dayTable.getByRole('rowheader').first()).toHaveText(/19 October$/);
      await expect(dayTable.getByRole('rowheader').last()).toHaveText(/1 October$/);
      await expect(row('4 October')).toHaveText(/€41\.20.*€991\.20.*€950\.00/);
      await expect(row('6 October')).toHaveText(/€0\.00.*€1,011\.20/);
      await expect(row('12 October')).toHaveText(/-€15\.00.*€1,089\.10/);
      await expect(row('19 October')).toHaveText(/No data/);
      await row('5 October').getByRole('link', {name: '€1,011.20'}).click();
      await expect(page).toHaveURL(/\/transactions\?/);
      expect(JSON.parse(opened(page).get('date')!)).toEqual({
        from: '2026-10-01',
        to: '2026-10-05',
      });
      await expect(spentSummary(page)).toContainText('€1,011.20');
      expect(await page.evaluate(() => window.history.length)).toBe(history + 1);
      await page.goBack();
      await expect(chart).toHaveAttribute(
        'aria-valuetext',
        '5 October, €1,011.20 spent, usual €1,012.38',
      );
      await expect(dayByDay).toBeFocused();

      await dayByDay.click();
      await row('5 October').getByRole('link', {name: '€20.00'}).click();
      await expect(page).toHaveURL(/\/transactions\?/);
      expect(JSON.parse(opened(page).get('date')!)).toEqual({
        from: '2026-10-05',
        to: '2026-10-05',
      });
      await page.goBack();
      await expect(chart).toHaveAttribute('aria-valuetext', /^5 October, /);
      await expect(dayByDay).toBeFocused();

      await dayByDay.click();
      await row('14 October').getByRole('link').last().click();
      await expect(page).toHaveURL(/\/transactions\?/);
      await page.goBack();
      await expect(chart).toHaveAttribute('aria-valuetext', /^14 October, /);
      await expect(page).not.toHaveURL(/[?&]day=/);
    });

    test('Left over opens the income and spending behind it, and Home in the navigation shows all accounts', async ({
      page,
    }) => {
      await readCurrentAccount(page);
      await home(page)
        .spending.getByRole('link', {name: /^Left over so far/})
        .click();
      await expect(page).toHaveURL(/\/transactions\?/);
      await expect(listed(page, 'Example Market').first()).toBeVisible();
      await expect(listed(page, 'Alex Example')).toHaveCount(0);
      await page.goBack();
      await expect(home(page).scopeBand).toBeVisible();

      await sidebar(page).link('Home').click();
      await expect(home(page).heldBack).toBeVisible();
      await expect(home(page).figure).toHaveText('€965.00');
    });
  });

const BOTH_TEXTS = {usual: atUsualText, '150%': atLargeText};
const LONG_JOINT = 'Example Joint Household Current Account for Shared Everyday Expenses';
const LONG_SAVINGS = 'Example Long-Term Savings Account with Instant Access for Holidays';
const LONG_CARD = 'Example Joint Household Credit Card for Rent and Utilities';

for (const {width, height, texts} of [
  {width: 275, height: 844, texts: {usual: atUsualText}},
  {width: 320, height: 844, texts: BOTH_TEXTS},
  {width: 390, height: 844, texts: BOTH_TEXTS},
  {width: 834, height: 900, texts: BOTH_TEXTS},
  {width: 1000, height: 900, texts: BOTH_TEXTS},
  {width: 1440, height: 900, texts: BOTH_TEXTS},
])
  test(`at ${width}px with ${Object.keys(texts).join(' and ')} text, leaving out one late account after the other and showing all again keeps the heading and the chart in place`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    const [current, savings] = lateSavingsHome();
    Object.assign(current.accounts[0], {alias: LONG_JOINT});
    Object.assign(savings.accounts[0], {alias: LONG_SAVINGS});
    const card = {
      ...savings.accounts[0],
      alias: LONG_CARD,
      balance: '-40.00',
      transactionsFetchedThrough: '2026-10-08',
      transactions: [],
    };
    for (const bank of [current, savings, {...savings, accounts: [card]}]) await bankData(bank);
    await page.goto('/');
    const {chart, figure, heldBack, scopeBand, showAll, spending} = home(page);
    const places = async () => {
      const [heading, plot] = await Promise.all([
        boxOf(spending.getByRole('heading', {name: 'Spending'})),
        boxOf(chart),
      ]);
      return {left: [heading.x, plot.x], width: plot.width, apart: plot.y - heading.y};
    };
    const leaveOutAndShowAll = async () => {
      const all = await places();
      await heldBack.getByRole('button', {name: `Leave it out, ${LONG_SAVINGS}`}).click();
      await expect(scopeBand).toHaveText(/ \+1$/);
      await expect(heldBack).toContainText(`${LONG_CARD} has no data after 8 Oct`);
      expect(layoutShifts(all, await places())).toEqual([]);
      await heldBack.getByRole('button', {name: `Leave it out, ${LONG_CARD}`}).click();
      await expect(heldBack).toHaveCount(0);
      await expect(scopeBand).toContainText(LONG_JOINT);
      await expect(figure).toHaveText('€1,109.09');
      expect(layoutShifts(all, await places())).toEqual([]);
      await showAll.click();
      await expect(scopeBand).toHaveCount(0);
      await expect(figure).toHaveText('€965.00');
      expect(layoutShifts(all, await places())).toEqual([]);
    };
    await expect(heldBack).toBeVisible();
    await expectLoaded(page);
    for (const at of Object.values(texts)) await at(page, leaveOutAndShowAll);
  });

test('an out-of-date account counts without holding the reading back, a new account says when it starts, and the figure opens the same total', async ({
  page,
  bankData,
}) => {
  for (const bank of oldAndNewAccountsHome()) await bankData(bank);
  await page.goto('/');
  const {delta, figure, heldBack, outOfDate} = home(page);
  await expect(figure).toHaveText('€1,020.40');
  await expect(heldBack).toHaveCount(0);
  await expect(outOfDate).toHaveText('Old card has no data after 31 Aug');
  await expect(delta).toContainText('New account counts from 6 Oct');
  await figure.click();
  await expect(spentSummary(page)).toContainText('€1,020.40');
});

for (const width of [390, 1280])
  test(`at ${width}px several accounts without recent data get one line, whose list says what each kind means and leaves out the late ones without moving anything`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const [current, savings] = lateSavingsHome();
    const [late] = savings.accounts;
    const old = {...late, transactionsFetchedThrough: '2026-08-31', transactions: []};
    await bankData(current);
    await bankData({
      ...savings,
      accounts: [
        late,
        {...late, alias: 'Holiday savings', transactions: []},
        {...old, alias: 'Old card'},
        {...old, alias: LONG_SAVINGS},
      ],
    });
    await bankData({bankName: 'Example Second Bank', accounts: [{name: 'Example Shared'}]});
    await page.goto('/');
    const {chart, chosenAccounts, noRecentData, scopeBand, spending} = home(page);
    const dialog = (name: string) => page.getByRole('dialog', {name});
    await expect(noRecentData).toHaveText('5 accounts have no recent data');
    await expectLoaded(page);
    const line = noRecentData.locator('xpath=ancestor::p');
    await expect(line.locator('svg').first()).toHaveCSS(
      'color',
      await themeColour(page, 'attention'),
    );
    const room = line.locator('xpath=../..');
    expect((await boxOf(room)).height).toBeLessThan(2.5 * (await boxOf(line)).height);
    const heading = spending.getByRole('heading', {name: 'Spending'});
    const toChart = async () => (await boxOf(chart)).y - (await boxOf(heading)).y;
    const before = await toChart();
    for (const text of [atUsualText, atLargeText])
      await text(page, async () => expect(await wordsUnder(noRecentData)).toEqual([]));

    await noRecentData.click();
    const list = dialog('5 accounts have no recent data');
    await expect(list.getByRole('heading', {level: 3})).toHaveText([
      'Your totals stop at 2 Oct',
      'No data for over a month',
      'No data yet',
    ]);
    const group = (name: string) => list.getByRole('region', {name});
    const rules = await list.getByRole('region').evaluateAll((groups) =>
      groups.map((one) => {
        const {borderTopWidth, marginTop, paddingTop} = getComputedStyle(one);
        return {line: borderTopWidth, isEven: marginTop === paddingTop};
      }),
    );
    expect(rules).toEqual([
      {line: '0px', isEven: true},
      {line: '1px', isEven: true},
      {line: '1px', isEven: true},
    ]);
    const behind = group('Your totals stop at 2 Oct');
    await expect(behind.getByRole('listitem')).toHaveText([
      'Holiday savingsNo data after 2 Oct',
      'SavingsNo data after 2 Oct',
    ]);
    const longAgo = group('No data for over a month');
    await expect(longAgo.getByRole('listitem')).toHaveText([
      `${LONG_SAVINGS}No data after 31 Aug`,
      'Old cardNo data after 31 Aug',
    ]);
    const longName = longAgo.getByText(LONG_SAVINGS);
    await atLargeText(page, async () =>
      expect(await longName.evaluate((name) => name.scrollHeight <= name.clientHeight)).toBe(true),
    );
    await expect(longAgo).toContainText(
      "These don't hold your totals back. Their older transactions still count.",
    );
    await expect(group('No data yet').getByRole('listitem')).toHaveText(['Example Shared']);
    await expectAccessible(page);

    await behind.getByRole('button', {name: 'Leave them out'}).click();
    await expect(scopeBand).toHaveText('Example Shared +3');
    await expect(chosenAccounts).toBeFocused();
    expect(await toChart()).toBeCloseTo(before, 0);
    await expect(noRecentData).toHaveText('3 accounts have no recent data');
    await noRecentData.click();
    await expect(dialog('3 accounts have no recent data').getByRole('listitem')).toHaveText([
      `${LONG_SAVINGS}No data after 31 Aug`,
      'Old cardNo data after 31 Aug',
      'Example Shared',
    ]);
    await page.keyboard.press('Escape');
    await page.goBack();
    await expect(noRecentData).toBeFocused();
  });

function severalJoined() {
  const [current, joined] = oldAndNewAccountsHome();
  joined.accounts.push({
    ...joined.accounts[0],
    alias: 'New savings',
    transactions: [paid('2026-10-09', '-8.00', 'Example Kiosk', 'EATING_OUT')],
  });
  return [current, joined];
}

test('several accounts that joined later get one line on Home and in a category, which opens the list of their first days', async ({
  page,
  bankData,
}) => {
  for (const bank of severalJoined()) await bankData(bank);
  const line = page.getByRole('button', {name: '2 accounts count from a later date'});
  const list = page.getByRole('dialog', {name: '2 accounts count from a later date'});
  for (const path of ['/', '/trends/categories/EATING_OUT']) {
    await page.goto(path);
    await line.click();
    await expect(list.getByRole('listitem')).toHaveText([
      'New accountFrom 6 Oct',
      'New savingsFrom 9 Oct',
    ]);
    await page.keyboard.press('Escape');
    await expect(line).toBeFocused();
  }
});

for (const width of [360, 1480])
  test(`at ${width}px the comparison with its links stands level and in one size on Home and Trends`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    for (const bank of severalJoined()) await bankData(bank);
    for (const [path, line] of [
      ['/', home(page).delta],
      ['/trends', spent(page).delta],
    ] as const) {
      await page.goto(path);
      await expect(line).toContainText(/ (than|as|with) /);
      await expectLoaded(page);
      expect(await unevenWords(line), path).toEqual([]);
    }
  });

for (const width of [390, 1480])
  test(`at ${width}px the comparison stands at one distance below the figure, with and without a line on accounts that joined later`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const [current, joined] = severalJoined();
    const distances = async () => {
      const found: number[] = [];
      for (const [path, figure, delta] of [
        ['/', home(page).figure, home(page).delta],
        ['/trends', spent(page).amount, spent(page).delta],
      ] as const) {
        await page.goto(path);
        await expect(delta).toContainText(/ (than|as|with) /);
        await expectLoaded(page);
        found.push((await firstWordTop(delta)) - (await boxOf(figure)).y);
      }
      return found;
    };
    await bankData(current);
    const [onHome, onTrends] = await distances();
    await bankData(joined);
    const line = page.getByRole('button', {name: '2 accounts count from a later date'});
    const [onHomeWithLine, onTrendsWithLine] = await distances();
    await expect(line).toBeVisible();
    expect(onHomeWithLine).toBeCloseTo(onHome, 0);
    expect(onTrendsWithLine).toBeCloseTo(onTrends, 0);
  });

test.describe('on a touch phone 320 px wide', () => {
  test.use({viewport: {width: 320, height: 800}, hasTouch: true, isMobile: true});

  test('the line on several accounts that joined later takes presses across 44 px without reaching the words or the choice above it', async ({
    page,
    bankData,
  }) => {
    for (const bank of severalJoined()) await bankData(bank);
    const line = page.getByRole('button', {name: '2 accounts count from a later date'});
    for (const path of ['/', '/trends', '/trends/categories/EATING_OUT']) {
      await page.goto(path);
      await expect(line).toBeVisible();
      await expectLoaded(page);
      expect(await wordsUnder(line, {within: 42}), path).toEqual([]);
    }
    for (const phone of [320, 390, 820]) {
      await page.setViewportSize({width: phone, height: 800});
      await page.goto('/trends');
      const {delta} = spent(page);
      await expect(line).toBeVisible();
      await expectLoaded(page);
      const choice = delta.getByRole('button', {name: /^Compared with /});
      for (const [name, control] of Object.entries({choice, line, figure: spent(page).amount}))
        expect(await pressableHeight(control), `${name} at ${phone}px`).toBeGreaterThanOrEqual(43);
      const {x, y, width, height} = await boxOf(choice);
      await page.touchscreen.tap(x + width / 2, y + height / 2 + 18);
      await expect(page.getByRole('dialog', {name: 'Compare with'})).toBeVisible();
    }
  });
});

test('days between two statements read as no data, the month is not compared with usual, and the figure opens the same total', async ({
  page,
  freshAccount: _account,
}) => {
  const housing = ['04', '05', '06', '07', '08', '09'].map((month) => ({
    amount: '-500.00',
    day: `2026-${month}-10`,
    info: 'Example Housing',
  }));
  await importStatements(page.request, [
    statementFile(
      'before.xml',
      camt053({
        opening: '4000.00',
        closing: '961.00',
        entries: [
          {amount: '1.00', day: '2026-03-01', info: 'Example Interest'},
          ...housing,
          {amount: '-40.00', day: '2026-10-02', info: 'Example Market'},
          {amount: '0.00', day: '2026-10-04', info: 'Example Notice'},
        ],
      }),
    ),
    statementFile(
      'after.xml',
      camt053({
        opening: '936.00',
        closing: '907.00',
        entries: [
          {amount: '0.50', day: '2026-10-07', info: 'Example Interest'},
          {amount: '-30.00', day: '2026-10-09', info: 'Example Cafe'},
          {amount: '0.50', day: '2026-10-14', info: 'Example Interest'},
        ],
      }),
    ),
  ]);
  await page.goto('/');
  const {chart, delta, figure, onlyDay, usualLine} = home(page);
  await expect(figure).toHaveText('€70.00');
  await expect(delta).toHaveText(
    'Not compared with usual NL91 ABNA 0417 1643 00 has no data for 5 – 6 Oct',
  );
  await expect(usualLine).toHaveCount(0);
  await chart.focus();
  await page.keyboard.press('Home');
  for (let day = 1; day < 5; day++) await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', '5 October, no data');
  await expect(delta).toHaveText('NL91 ABNA 0417 1643 00 has no data for 5 – 6 Oct');
  await expect(onlyDay).toHaveCount(0);
  await page.keyboard.press('Escape');
  await figure.click();
  await expect(spentSummary(page)).toContainText('€70.00');
});

test('with too little history the reading says there is nothing to compare with, and the figure opens the same total', async ({
  page,
  bankData,
}) => {
  await bankData(shortHistoryHome());
  await page.goto('/');
  const {delta, figure, usualLine} = home(page);
  await expect(figure).toHaveText('€70.50');
  await expect(delta).toHaveText('Not enough history to compare with usual');
  await expect(usualLine).toHaveCount(0);
  await figure.click();
  await expect(spentSummary(page)).toContainText('€70.50');
});

test('leaving out an account that spent hundreds of thousands keeps the chart in place while its amounts get shorter', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const [current, savings] = lateSavingsHome();
  savings.accounts[0].transactions!.push({
    amount: '-250000.00',
    bookingDate: '2026-10-01',
    description: 'Example Builder',
    counterpartyName: 'Example Builder',
    category: 'SHOPPING',
  });
  for (const bank of [current, savings]) await bankData(bank);
  await page.goto('/');
  const {chart, figure, heldBack, spending} = home(page);
  await expect(figure).toHaveText('€250,965.00');
  const largest = spending.getByText('€300k', {exact: true});
  await expect(largest).toBeVisible();
  await expectLoaded(page);
  const before = await boxOf(chart);
  await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
  await expect(figure).toHaveText('€1,109.09');
  await expect(largest).toHaveCount(0);
  expect(layoutShifts(before, await boxOf(chart))).toEqual([]);
});

test('an earlier month is compared with usual whole months, the days it doesn’t have included', async ({
  page,
  bankData,
}) => {
  await bankData(
    withRows(
      cashFlowBankData({firstMonth: '2026-01', through: '2026-10-14'}),
      paid('2026-03-31', '-300.00', 'Example Store', 'SHOPPING'),
    ),
  );
  await page.goto('/?period=2026-04-01');
  const {delta, figure} = home(page);
  await expect(figure).toHaveText('€2,000.00');
  await expect(delta).toHaveText('€600.00 less than usual Usual €2,600.00');
});
