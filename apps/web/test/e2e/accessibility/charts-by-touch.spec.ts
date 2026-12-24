import type {Locator, Page} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {mockSyntheticHome} from '../../data/home-history.data';
import {mockRecurringPage, recurringLists, recurringSeries} from '../../data/recurring.data';
import {expect, home, test} from '../../fixtures';
import {animationsSettled, boxOf, expectLoaded, fingerOn, layoutShifts} from '../../utils/layout';
import {panelChart} from '../../utils/panel-chart';
import {byCategory, centreOf} from '../../utils/trends';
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
        plot: panelChart(page.getByRole('main')).first(),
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
      const plot = panelChart(detail(page));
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
    await expect(plot.locator('.recharts-active-dot, .recharts-tooltip-cursor')).toHaveCount(0);
  });

const SLICES = [
  {until: 216, reads: 'Housing and utilities€1,20060%'},
  {until: 306, reads: 'Groceries€50025%'},
  {until: 342, reads: 'Shopping€20010%'},
  {until: 353, reads: 'Transportation€603%'},
];

async function openRing(page: Page) {
  await page.setViewportSize({width: 390, height: 420});
  await mockSyntheticHome(page);
  await page.goto('/trends?period=2026-10');
  const section = byCategory(page);
  const ring = section.getByRole('group', {name: 'Share by category'});
  await expectLoaded(page);
  await ring.evaluate((element) => element.scrollIntoView({block: 'center'}));
  const box = await boxOf(ring);
  const pointAt = (degrees: number, reach = 0.42) => ({
    x: box.x + box.width * (0.5 + reach * Math.sin((degrees * Math.PI) / 180)),
    y: box.y + box.height * (0.5 - reach * Math.cos((degrees * Math.PI) / 180)),
  });
  return {ring, box, pointAt, centre: centreOf(section), finger: await fingerOn(page)};
}

for (const start of [90, 270])
  test(`Trends' ring: from ${start / 30} o'clock a held finger reads every slice all the way round while the page stays still`, async ({
    page,
  }) => {
    const {ring, box, pointAt, centre, finger} = await openRing(page);
    await expect(centre).toHaveText('');
    const readsAt = (degrees: number) => SLICES.find(({until}) => degrees % 360 < until)!.reads;
    await finger.down(pointAt(start));
    await expect(centre).toHaveText(readsAt(start));
    for (let turned = 10; turned <= 360; turned += 10) {
      await finger.moveTo(pointAt(start + turned), 1);
      await expect(centre).toHaveText(readsAt(start + turned));
    }
    await finger.moveTo({y: box.y - 40});
    await expect(centre).not.toHaveText('');
    const reading = await centre.textContent();
    await finger.lift();
    await expect(centre).toHaveText(reading!);
    expect(layoutShifts(box, await boxOf(ring)), 'the page stays still').toEqual([]);
  });

test("Trends' ring: moving up without a hold scrolls without reading, and a touch in the corner reads nothing", async ({
  page,
}) => {
  const {ring, box, pointAt, centre, finger} = await openRing(page);
  await page.touchscreen.tap(box.x + 4, box.y + 4);
  await finger.down(pointAt(90));
  await finger.moveTo({y: box.y - 60});
  await finger.lift();
  await expect.poll(async () => (await boxOf(ring)).y).toBeLessThan(box.y);
  await expect(centre).toHaveText('');
  await expect(page).toHaveURL('/trends?period=2026-10');
});

test("Trends' ring: a finger resting in its empty middle reads nothing and leaves the page to scroll", async ({
  page,
}) => {
  const {ring, box, pointAt, centre, finger} = await openRing(page);
  await finger.down(pointAt(0, 0));
  await page.waitForFunction(
    (from) => performance.now() - from > 400,
    await page.evaluate(() => performance.now()),
  );
  await finger.moveTo({y: box.y - 40});
  await finger.lift();
  await expect.poll(async () => (await boxOf(ring)).y).toBeLessThan(box.y);
  await expect(centre).toHaveText('');
});
