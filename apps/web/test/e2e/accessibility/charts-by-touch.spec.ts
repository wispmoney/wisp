import type {Locator, Page} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {mockSyntheticHome} from '../../data/home-history.data';
import {mockRecurringPage, recurringLists, recurringSeries} from '../../data/recurring.data';
import {accountsPage, expect, home, test} from '../../fixtures';
import {animationsSettled, boxOf, expectLoaded, fingerOn} from '../../utils/layout';
import {openSeries, paymentChart, paymentReadout} from '../../utils/upcoming';

// Playwright: only Chromium's DevTools protocol can send touches.
test.skip(({browserName}) => browserName !== 'chromium');
test.use({
  storageState: {cookies: [], origins: []},
  timezoneId: 'Europe/Amsterdam',
  hasTouch: true,
  isMobile: true,
});

type Reading = string | RegExp;

type Stop = [share: number, reading: Reading];

type Chart = {
  name: string;
  width?: number;
  height?: number;
  open: (page: Page) => Promise<{plot: Locator; reads: (reading: Reading) => Promise<void>}>;
  rest: Reading;
  at: [Stop, Stop, Stop];
  end: Reading;
  keepsReading: boolean;
};

const NOTHING = '';

const textIn = (line: Locator) => (reading: Reading) =>
  expect
    .poll(async () => ((await line.count()) ? line.first().textContent() : NOTHING))
    .toMatch(reading === NOTHING ? /^$/ : reading);

const bill = (index: number, name: string, thisMonth: RecurringSeries['thisMonth']) =>
  recurringSeries({
    key: `e${index}`.repeat(16),
    name,
    amountKind: 'VARIABLE',
    amountRange: {low: '20.00', high: '40.00'},
    thisMonth,
  });

const BILLS = recurringLists([
  bill(1, 'Example Gym', {paid: [{date: '2026-10-03', amount: '30.00'}], due: []}),
  bill(2, 'Example Energy', {paid: [], due: [{date: '2026-10-05', amount: '30.00', late: true}]}),
  bill(3, 'Example Phone', {paid: [], due: [{date: '2026-10-25', amount: '30.00', late: false}]}),
]);

async function openUpcoming(page: Page) {
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00Z'));
  await mockRecurringPage(page, BILLS);
  await page.goto('/upcoming');
}

const balance: Omit<Chart, 'name'> = {
  open: async (page) => {
    await mockSyntheticHome(page);
    await page.goto('/trends?view=balance&interval=year&period=2025-01-01');
    const plot = page.getByRole('slider', {name: 'Balance at the end of the month'});
    return {
      plot,
      reads: (reading) => expect(plot).toHaveAttribute('aria-valuetext', reading),
    };
  },
  rest: /^31 December/,
  at: [
    [0.2, /^31 March/],
    [0.5, /^(30 June|31 July)/],
    [0.8, /^31 October/],
  ],
  end: /^31 December/,
  keepsReading: true,
};

const CHARTS: Chart[] = [
  {
    name: "Home's spending",
    open: async (page) => {
      await mockSyntheticHome(page);
      await page.goto('/');
      const {chart} = home(page);
      return {
        plot: chart,
        reads: (reading) => expect(chart).toHaveAttribute('aria-valuetext', reading),
      };
    },
    rest: /^5 November/,
    at: [
      [1 / 29, /^2 November/],
      [2 / 29, /^3 November/],
      [3 / 29, /^4 November/],
    ],
    end: /^5 November/,
    keepsReading: true,
  },
  {name: "Trends' balance per month", height: 640, ...balance},
  {name: "Trends' wide balance per month", width: 1024, height: 560, ...balance},
  {
    name: 'the total balance',
    height: 640,
    open: async (page) => {
      await mockSyntheticHome(page);
      await page.goto('/accounts');
      const {balanceLine, total} = accountsPage(page);
      const plot = balanceLine(total);
      return {
        plot,
        reads: (reading) => expect(plot).toHaveAttribute('aria-valuetext', reading),
      };
    },
    rest: /^5 November/,
    at: [
      [0.2, /^31 May/],
      [0.5, /^(30 November|31 December)/],
      [0.8, /^(31 May|30 June|31 July)/],
    ],
    end: /^5 November/,
    keepsReading: true,
  },
  {
    name: "a recurring payment's last payments",
    height: 640,
    open: async (page) => {
      await openUpcoming(page);
      await openSeries(page, 'Example Energy');
      const plot = paymentChart(page);
      await animationsSettled(plot);
      return {plot, reads: textIn(paymentReadout(page))};
    },
    rest: /^3 Sep/,
    at: [
      [0.2, /^3 May/],
      [0.5, /^3 Jul/],
      [0.8, /^3 Aug/],
    ],
    end: /^3 Sep/,
    keepsReading: true,
  },
];

for (const {name, width = 390, height = 420, open, rest, at, end, keepsReading} of CHARTS)
  test(`${name}: a held or sideways finger reads each point, and moving up scrolls without reading`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await page.addInitScript(() =>
      addEventListener('contextmenu', ({defaultPrevented}) => {
        if (!defaultPrevented) document.documentElement.dataset.menu = '';
      }),
    );
    const [first, middle, last] = at;
    const {plot, reads} = await open(page);
    await reads(rest);
    await expectLoaded(page);
    const box = await boxOf(plot);
    const pointAt = (share: number) => ({
      x: box.x + box.width * share,
      y: box.y + box.height / 2,
    });
    const finger = await fingerOn(page);

    await finger.down(pointAt(first[0]));
    await finger.tremble();
    await reads(first[1]);
    await finger.moveTo({x: pointAt(middle[0]).x});
    await reads(middle[1]);
    await finger.moveTo({x: pointAt(last[0]).x});
    await reads(last[1]);
    await finger.moveTo({x: width - 1});
    await reads(end);
    await finger.moveTo({x: pointAt(last[0]).x});
    await reads(last[1]);
    await finger.lift();
    await reads(keepsReading ? last[1] : rest);

    await finger.down(pointAt(last[0]));
    await finger.moveTo({x: pointAt(middle[0]).x});
    await finger.moveTo({x: pointAt(first[0]).x});
    await reads(first[1]);
    await finger.secondDown(pointAt(middle[0]));
    await finger.lift();
    await reads(keepsReading ? first[1] : rest);
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
    await expect(page.locator('html')).not.toHaveAttribute('data-menu');

    const before = (await boxOf(plot)).y;
    await finger.down(pointAt(middle[0]));
    await finger.moveTo({y: pointAt(middle[0]).y - 120});
    await finger.lift();
    await reads(keepsReading ? first[1] : rest);
    await expect.poll(async () => (await boxOf(plot)).y).toBeLessThan(before);
  });
