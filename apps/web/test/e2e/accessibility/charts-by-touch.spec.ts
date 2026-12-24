import type {Locator, Page} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {mockSyntheticHome} from '../../data/home-history.data';
import {mockRecurringPage, recurringLists, recurringSeries} from '../../data/recurring.data';
import {expect, home, test} from '../../fixtures';
import {animationsSettled, boxOf, expectLoaded, fingerOn} from '../../utils/layout';
import {barChart, detail, openSeries, paymentReadout, readout} from '../../utils/upcoming';

// Playwright: only Chromium's DevTools protocol can send touches.
test.skip(({browserName}) => browserName !== 'chromium');
test.use({
  storageState: {cookies: [], origins: []},
  timezoneId: 'Europe/Amsterdam',
  hasTouch: true,
  isMobile: true,
});

type Reading = string | RegExp;

type Chart = {
  name: string;
  width?: number;
  height?: number;
  open: (page: Page) => Promise<{plot: Locator; reads: (reading: Reading) => Promise<void>}>;
  rest: Reading;
  at: Record<0.2 | 0.5 | 0.8, Reading>;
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

const leftOver = {
  open: async (page: Page) => {
    await mockSyntheticHome(page);
    await page.goto('/trends?tab=cash');
    const chart = page.getByRole('region', {name: 'Left over each month'});
    return {
      plot: chart.getByRole('list').or(chart.getByRole('slider')).first(),
      reads: textIn(chart.getByText(/^(\w+ \d{4})( · so far)?Left over/)),
    };
  },
  rest: NOTHING,
  at: {0.2: /^February 2026/, 0.5: /^June 2026/, 0.8: /^September 2026/},
  end: /^November 2026/,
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
    at: {0.2: /^2 November/, 0.5: /^3 November/, 0.8: /^4 November/},
    end: /^5 November/,
    keepsReading: true,
  },
  {name: "Trends' left over per month", height: 640, ...leftOver, keepsReading: false},
  {name: "Trends' wide left over per month", width: 1024, ...leftOver, keepsReading: true},
  {
    name: 'the total balance',
    open: async (page) => {
      await mockSyntheticHome(page);
      await page.goto('/accounts');
      return {
        plot: page.getByRole('main').locator('[data-slot="chart"]').first(),
        reads: textIn(page.getByRole('main').getByText(/^On \d+ \w+/)),
      };
    },
    rest: NOTHING,
    at: {0.2: 'On 28 Feb 2025', 0.5: 'On 30 Nov 2025', 0.8: 'On 31 Jul'},
    end: NOTHING,
    keepsReading: false,
  },
  {
    name: "Upcoming's bills this month",
    open: async (page) => {
      await openUpcoming(page);
      const chart = barChart(page);
      return {plot: chart.getByRole('img'), reads: textIn(readout(chart))};
    },
    rest: NOTHING,
    at: {0.2: /^Paid/, 0.5: /^Late/, 0.8: /^Still due/},
    end: /^Still due/,
    keepsReading: true,
  },
  {
    name: "a recurring payment's last payments",
    open: async (page) => {
      await openUpcoming(page);
      await openSeries(page, 'Example Energy');
      const plot = detail(page).locator('[data-slot="chart"]');
      await page.mouse.move(0, 0);
      await animationsSettled(plot);
      return {plot, reads: textIn(paymentReadout(page))};
    },
    rest: NOTHING,
    at: {0.2: /3 Apr$/, 0.5: /3 Jun$/, 0.8: /3 Aug$/},
    end: /3 Sep$/,
    keepsReading: false,
  },
];

for (const {name, width = 390, height = 420, open, rest, at, end, keepsReading} of CHARTS)
  test(`${name}: a held or sideways finger reads each point, and moving up scrolls without reading`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({width, height});
    await page.addInitScript(() =>
      addEventListener('contextmenu', ({defaultPrevented}) => {
        if (!defaultPrevented) document.documentElement.dataset.menu = '';
      }),
    );
    const {plot, reads} = await open(page);
    await expectLoaded(page);
    await reads(rest);
    const box = await boxOf(plot);
    const pointAt = (share: number) => ({
      x: box.x + box.width * share,
      y: box.y + box.height / 2,
    });
    const finger = await fingerOn(page);

    await finger.down(pointAt(0.2));
    await finger.tremble();
    await reads(at[0.2]);
    await finger.moveTo({x: pointAt(0.5).x});
    await reads(at[0.5]);
    await finger.moveTo({x: pointAt(0.8).x});
    await reads(at[0.8]);
    await finger.moveTo({x: width - 1});
    await reads(end);
    await finger.moveTo({x: pointAt(0.8).x});
    await reads(at[0.8]);
    await finger.lift();
    await reads(keepsReading ? at[0.8] : rest);

    await finger.down(pointAt(0.8));
    await finger.moveTo({x: pointAt(0.5).x});
    await finger.moveTo({x: pointAt(0.2).x});
    await reads(at[0.2]);
    await finger.secondDown(pointAt(0.5));
    await finger.lift();
    await reads(keepsReading ? at[0.2] : rest);
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
    await expect(page.locator('html')).not.toHaveAttribute('data-menu');

    const before = (await boxOf(plot)).y;
    await finger.down(pointAt(0.5));
    await finger.moveTo({y: pointAt(0.5).y - 120});
    await finger.lift();
    await reads(keepsReading ? at[0.2] : rest);
    await expect.poll(async () => (await boxOf(plot)).y).toBeLessThan(before);
  });

test("Trends' ring: a held finger follows the slices, and moving up scrolls without reading", async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 420});
  await mockSyntheticHome(page);
  await page.goto('/trends?period=2026-10');
  const ring = page.getByRole('group', {name: 'Share by category'});
  const centre = ring.locator('xpath=following-sibling::div');
  await expectLoaded(page);
  await expect(centre).toHaveText('');
  await ring.evaluate((element) => element.scrollIntoView({block: 'center'}));
  const box = await boxOf(ring);
  const pointAt = (share: number) => ({x: box.x + box.width * share, y: box.y + box.height / 2});
  const finger = await fingerOn(page);

  await finger.down(pointAt(0.08));
  await finger.tremble();
  await expect(centre).toHaveText('Groceries€50025%');
  await finger.moveTo({x: pointAt(0.92).x});
  await expect(centre).toHaveText('Housing and utilities€1,20060%');
  await finger.lift();
  await expect(centre).toHaveText('Housing and utilities€1,20060%');

  await finger.down(pointAt(0.08));
  await finger.moveTo({y: box.y - 40});
  await finger.lift();
  await expect.poll(async () => (await boxOf(ring)).y).toBeLessThan(box.y);
  await expect(centre).toHaveText('Housing and utilities€1,20060%');
  await expect(page).toHaveURL('/trends?period=2026-10');
});
