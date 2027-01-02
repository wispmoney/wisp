import type {Locator} from '@playwright/test';

import {
  HOME_NOW,
  OCTOBER_NOW,
  homeBankData,
  lateSavingsHome,
  paid,
  toCategorize,
} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  pageScroller,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';

const NOV_12 = new Date('2026-11-12T12:00:00.000Z');
const SYNCED = '2026-11-12T11:00:00.000Z';

const splitFigures = (scope: Locator) =>
  scope.evaluate((root) => {
    const figures = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (text) =>
      /^[-+]?€[\d,]+(\.\d\d)?$/.test(text.textContent!)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
    );
    const split: string[] = [];
    while (figures.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(figures.currentNode);
      if (new Set([...range.getClientRects()].map(({bottom}) => Math.round(bottom))).size > 1)
        split.push(figures.currentNode.textContent!);
    }
    return split;
  });

const touchingCells = (table: Locator) =>
  table.getByRole('row').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const cells = [...row.querySelectorAll('td, th[scope=col]')].map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return {text: cell.textContent, box: range.getBoundingClientRect()};
      });
      return cells
        .slice(1)
        .filter(({box}, index) => {
          const before = cells[index].box;
          return box.top < before.bottom - 4 && box.left - before.right < 4;
        })
        .map(({text}) => text);
    }),
  );

const missedPresses = (area: Locator) =>
  area.getByRole('link').evaluateAll((links) =>
    links.flatMap((link) => {
      link.scrollIntoView({block: 'center'});
      const {left, top, width, height} = link.getBoundingClientRect();
      return [0.2, 0.5, 0.8]
        .filter((part) => {
          const pressed = document.elementFromPoint(left + width / 2, top + height * part);
          return !link.contains(pressed);
        })
        .map((part) => `${link.textContent} at ${part}`);
    }),
  );

const gapBeforeArrow = (link: Locator) =>
  link.evaluate((line) => {
    const amount = line.querySelector('.figure')!.getBoundingClientRect();
    return line.querySelector('svg')!.getBoundingClientRect().left - amount.right;
  });

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('without a usual month the chart has no usual line, and its line breaks at the days without data', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: SYNCED,
    accounts: [
      {
        syncCoveredFrom: '2026-11-05',
        syncCoveredThrough: '2026-11-08',
        transactionsFetchedThrough: '2026-11-08',
        transactions: [
          paid('2026-11-01', '-10.00', 'Example Shop', 'SHOPPING'),
          paid('2026-11-02', '-10.00', 'Example Shop', 'SHOPPING'),
          paid('2026-11-05', '-10.00', 'Example Cafe', 'EATING_OUT'),
          paid('2026-11-08', '-10.00', 'Example Cafe', 'EATING_OUT'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOV_12);
  await page.goto('/');
  const {chart} = home(page);
  await expect(home(page).countedDays).toHaveText('1 – 8 Nov');
  await expect(chart).toHaveAttribute('aria-valuemax', '11');
  await expect(home(page).spendingLines).toHaveCount(2);
  await expect(home(page).missingDays).toHaveCount(2);
  await expect(home(page).usualLine).toHaveCount(0);
  await expect(chart).toHaveAttribute('aria-valuetext', '8 November, €40.00 spent');
  await chart.focus();
  for (let day = 8; day > 3; day--) await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuetext', '3 November, no data');
  await expect(home(page).delta).toHaveText('Main account has no data for 3 – 4 Nov');
});

test('pressing the chart or moving along it with the keys reads a day and the usual by then', async ({
  page,
  bankData,
}) => {
  await bankData(
    homeBankData({
      through: '2026-11-12',
      november: [
        paid('2026-11-01', '-300.00', 'Example Store', 'SHOPPING'),
        paid('2026-11-03', '-1100.00', 'Example Furniture', 'SHOPPING'),
        paid('2026-11-08', '-50.00', 'Example Cafe', 'EATING_OUT'),
      ],
    }),
  );
  await page.clock.setFixedTime(NOV_12);
  await page.goto('/');
  const {chart, delta, figure, reset, dayPin} = home(page);
  await expect(delta).toHaveText('€81.33 less than usual Usual by 12 Nov €1,531.33');
  await expectLoaded(page);
  const {x, y, width, height} = await boxOf(chart);
  const press = (day: number) => page.mouse.click(x + (width * (day - 1)) / 29, y + height / 2);

  for (const [day, spent, compared] of [
    [3, '€1,400.00', '€38.67 more than usual Usual by 3 Nov €1,361.33'],
    [2, '€300.00', '€933.00 less than usual Usual by 2 Nov €1,233.00'],
    [6, '€1,400.00', '€25.83 more than usual Usual by 6 Nov €1,374.17'],
  ] as const) {
    await press(day);
    await expect(dayPin).toHaveText(`${day} Nov`);
    await expect(figure).toHaveText(spent);
    await expect(delta).toHaveText(compared);
  }
  await reset.click();
  await expect(dayPin).toHaveText('12 Nov');

  await chart.focus();
  await expect(chart).toHaveAttribute(
    'aria-valuetext',
    '12 November, €1,450.00 spent, usual €1,531.33',
  );
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuenow', '10');
  await expect(delta).toHaveText('€71.17 less than usual Usual by 10 Nov €1,521.17');
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuenow', '1');
  await page.keyboard.press('End');
  await expect(chart).toHaveAttribute('aria-valuenow', '12');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(chart).toHaveAttribute('aria-valuenow', '12');
  await expect(reset).toHaveCount(0);
});

const visibleDates = (chart: Locator) =>
  chart
    .getByText(/^\d+ Oct$/)
    .filter({visible: true})
    .evaluateAll((labels) =>
      labels
        .filter((label) => !label.closest('[data-chart-pin]'))
        .map((label) => {
          const {left, right} = label.getBoundingClientRect();
          return {text: label.textContent, left, right};
        })
        .sort((a, b) => a.left - b.left),
    );

for (const {width, height, at, text} of [
  {width: 250, height: 844, at: atUsualText, text: 'usual'},
  {width: 320, height: 844, at: atLargeText, text: '150%'},
  {width: 390, height: 844, at: atLargeText, text: '150%'},
  {width: 1000, height: 900, at: atLargeText, text: '150%'},
])
  test(`at ${text} text and ${width}px, reading a day without data keeps the chart still, every figure stays on one line, and nothing in Day by day touches`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    const [current, savings] = lateSavingsHome();
    current.accounts.push({
      name: 'A. Example',
      details: 'Example Joint Household Current Account for Rent and Utilities',
      transactionsFetchedThrough: current.accounts[0].transactionsFetchedThrough,
      transactions: [
        toCategorize('2026-10-13', '-3.00', 'Example Kiosk'),
        toCategorize('2026-10-19', '-3.00', 'Example Kiosk'),
      ],
    });
    await bankData(current);
    await bankData(savings);
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.goto('/');
    const {chart, delta, dayByDay, dayTable, heldBack, onlyDay, scopeBand} = home(page);
    await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
    await expect(scopeBand).toBeVisible();
    await expect(delta).toContainText('Rent and Utilities counts from 13 Oct');
    await expectLoaded(page);
    await at(page, async () => {
      await chart.focus();
      const top = (await boxOf(chart)).y;
      expect(await splitFigures(page.getByRole('main'))).toEqual([]);
      const gap = await gapBeforeArrow(onlyDay);
      expect(gap).toBeGreaterThan(2);
      expect(gap).toBeLessThan(8);
      const dates = await visibleDates(chart);
      expect(dates.length).toBeGreaterThan(1);
      expect(dates[0].text).toBe('1 Oct');
      expect(dates[dates.length - 1].text).toBe('31 Oct');
      for (const [index, date] of dates.slice(1).entries())
        expect(date.left, date.text).toBeGreaterThan(dates[index].right + 6);
      await page.keyboard.press('ArrowRight');
      await expect(delta).toHaveText('No data for 15 October');
      expect(layoutShifts(top, (await boxOf(chart)).y)).toEqual([]);
      await dayByDay.click();
      await expect(dayTable).toBeVisible();
      await animationsSettled(dayTable);
      expect(await splitFigures(dayTable)).toEqual([]);
      expect(await touchingCells(dayTable)).toEqual([]);
    });
  });

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  for (const {width, at, text} of [
    {width: 250, at: atUsualText, text: 'usual'},
    {width: 320, at: atLargeText, text: '150%'},
    {width: 390, at: atLargeText, text: '150%'},
    {width: 1000, at: atLargeText, text: '150%'},
  ])
    test(`at ${width}px with ${text} text, the headings and short amounts in Day by day stay apart, and a press anywhere on an amount reaches its own link`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.clock.setFixedTime(OCTOBER_NOW);
      for (const bank of lateSavingsHome()) await bankData(bank);
      await page.goto('/');
      const {dayByDay, dayTable} = home(page);
      await dayByDay.click();
      await expect(dayTable.getByRole('link').first()).toBeVisible();
      await animationsSettled(page.locator('body'));
      await at(page, async () => {
        expect(await touchingCells(dayTable)).toEqual([]);
        expect(await missedPresses(dayTable)).toEqual([]);
      });
    });

  test('tapping the chart reads that day until Reset goes back to the latest day, on the chart and without scrolling', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    const {chart, reset} = home(page);
    await expect(chart).toHaveAttribute('aria-valuetext', /^5 November/);
    await expectLoaded(page);
    const box = await boxOf(chart);
    await page.touchscreen.tap(box.x + (box.width * 2) / 29, box.y + box.height / 2);
    await expect(chart).toHaveAttribute(
      'aria-valuetext',
      '3 November, €1,200.00 spent, usual €1,361.33',
    );
    const scrolled = () => pageScroller(page).evaluate((element) => element.scrollTop);
    await pageScroller(page).evaluate((element) => element.scrollTo(0, 40));
    const before = await scrolled();
    await reset.tap();
    await expect(chart).toHaveAttribute('aria-valuetext', /^5 November/);
    await expect(reset).toHaveCount(0);
    await expect(chart).toBeFocused();
    expect(await scrolled()).toBe(before);
  });

  test('dragging along the chart reads each day without asking for figures or adding a history entry, and the page scrolls', async ({
    page,
    bankData,
  }) => {
    for (const bank of lateSavingsHome()) await bankData(bank);
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.setViewportSize({width: 390, height: 640});
    await page.goto('/');
    const {chart, figure, heldBack} = home(page);
    await heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
    await expect(figure).toHaveText('€1,109.09');

    const figures = recordQueries(page, /\/bank-transactions\/[a-z-]+$/).all;
    const history = await page.evaluate(() => window.history.length);
    await expectLoaded(page);
    const box = await boxOf(chart);
    const xOf = (day: number) => box.x + (box.width * (day - 1)) / 30;
    const middle = box.y + box.height / 2;
    await page.mouse.move(xOf(1), middle);
    await page.mouse.down();
    await page.mouse.move(xOf(8), middle, {steps: 6});
    await expect(figure).toHaveText('€1,040.10');
    await page.mouse.move(xOf(4), middle, {steps: 4});
    await page.mouse.up();
    await expect(figure).toHaveText('€991.20');
    expect(figures).toEqual([]);
    expect(await page.evaluate(() => window.history.length)).toBe(history);

    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => pageScroller(page).evaluate(({scrollTop}) => scrollTop))
      .toBeGreaterThan(0);
    await expect(chart).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  });
});
