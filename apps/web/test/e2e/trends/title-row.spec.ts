import type {Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {atLargeText, boxOf, layoutShifts} from '../../utils/layout';
import {waitForOfflineShell} from '../../utils/saved-data';
import {categoryPeriods, expectPeriodControlsFit} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const RING_ROOM = 4;
const IN_TITLE_FONT = /^"?Newsreader Variable/;

async function expectWholeNameInPeriodButton(page: Page) {
  const button = page.getByRole('main').getByRole('button', {name: /^Period, /});
  const name = await button.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const lines: DOMRect[] = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement!.checkVisibility({visibilityProperty: true})) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      lines.push(...range.getClientRects());
    }
    const [left, right] = [
      Math.min(...lines.map((line) => line.left)),
      Math.max(...lines.map((line) => line.right)),
    ];
    const box = element.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    return {
      lines: new Set(lines.map((line) => Math.round(line.top))).size,
      above: Math.min(...lines.map((line) => line.top)) - box.top,
      below: box.bottom - Math.max(...lines.map((line) => line.bottom)),
      before: left - box.left,
      after: box.right - right,
      isPressed: [left + 1, right - 1].map((x) =>
        element.contains(document.elementFromPoint(x, middle)),
      ),
    };
  });
  expect.soft(name.above).toBeGreaterThanOrEqual(0);
  expect.soft(name.below).toBeGreaterThanOrEqual(0);
  expect.soft(name.before).toBeGreaterThanOrEqual(RING_ROOM);
  expect.soft(name.after).toBeGreaterThanOrEqual(RING_ROOM);
  expect.soft(name.isPressed).toEqual([true, true]);
  return name.lines;
}

async function controlsPlace(page: Page) {
  const title = await boxOf(page.getByRole('heading', {level: 1, name: 'Trends'}));
  const previous = await boxOf(page.getByRole('button', {name: /^Previous /}));
  if (previous.y >= title.y + title.height) return 'below';
  expect.soft(previous.x).toBeGreaterThanOrEqual(title.x + title.width);
  return 'beside';
}

const fontIsThere = (page: Page) =>
  page.evaluate(() => document.fonts.check('1em "Newsreader Variable"'));

async function openInTitleFont(page: Page, address: string) {
  await page.goto(address);
  await expect.poll(() => fontIsThere(page)).toBe(true);
  await page.getByRole('link', {name: 'Upcoming'}).first().click();
  await expect(page.getByRole('heading', {level: 1, name: 'Upcoming'})).toBeVisible();
  await page.goBack();
}

for (const {width, place} of [
  {width: 320, place: 'below'},
  {width: 390, place: 'beside'},
])
  test(`at ${width}px the period controls stand ${place} Trends' title, a press anywhere on a period's name opens the picker, and the tabs start at the same height for every period`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 800});
    await bankData(cashFlowBankData({firstMonth: '2026-11'}));
    await page.clock.setFixedTime(HOME_NOW);
    const starts: number[][] = [];
    for (const [address, name, lines] of [
      ['', 'Nov 2026', 1],
      ['?period=2026-10-19&interval=week', '19 – 25 Oct', 1],
      ['?period=2025-12-25&interval=custom&to=2026-01-24', '25 Dec –\n24 Jan 2026', 2],
      ['?period=2024-09-28&interval=custom&to=2025-09-28', "28 Sep '24 –\n28 Sep '25", 2],
    ] as const) {
      await openInTitleFont(page, `/trends${address}`);
      const period = page.getByRole('button', {name: /^Period, /});
      await expect.soft(period).toContainText(name);
      expect.soft(await controlsPlace(page)).toBe(place);
      await expectPeriodControlsFit(page, width);
      expect.soft(await expectWholeNameInPeriodButton(page)).toBe(lines);
      const tabs = page.getByRole('tablist', {name: 'Show'});
      const start = [(await boxOf(tabs)).y];
      await atLargeText(page, async () => {
        expect.soft(await controlsPlace(page)).toBe('below');
        await expectPeriodControlsFit(page, width);
        await expectWholeNameInPeriodButton(page);
        start.push((await boxOf(tabs)).y);
      });
      starts.push(start);
    }
    expect(starts).toEqual([starts[0], starts[0], starts[0], starts[0]]);
  });

for (const [width, lines] of [
  [320, 2],
  [375, 1],
] as const)
  test(`at ${width}px a long category title stands beside Back and the accounts button, over ${lines === 1 ? 'one line' : 'two lines'}`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 800});
    await bankData(cashFlowBankData());
    await openInTitleFont(page, '/trends/categories/HOUSING_AND_UTILITIES');
    await expect(categoryPeriods(page)).toBeVisible();
    const row = page.getByTestId('page-title-row').filter({visible: true});
    const heading = row.getByRole('heading', {name: 'Housing and utilities'});
    await expect(heading).toHaveCSS('font-family', IN_TITLE_FONT);
    const back = await boxOf(row.getByRole('link', {name: 'Back to Trends'}));
    const accounts = await boxOf(row.getByRole('button'));
    const title = await boxOf(heading);
    expect(title.x - back.x - back.width).toBeCloseTo(12, 0);
    expect(title.x + title.width).toBeLessThanOrEqual(accounts.x);
    expect(accounts.y + accounts.height / 2).toBeCloseTo(back.y + back.height / 2, 0);
    const words = heading.locator('span:not([aria-hidden], [aria-hidden] *)');
    expect(
      await words.evaluate((text) =>
        Math.round(text.clientHeight / parseFloat(getComputedStyle(text).lineHeight)),
      ),
    ).toBe(lines);
  });

test("a long title whose font comes late keeps its lines and moves nothing below it, and the next page's title has the font", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 360, height: 800});
  await bankData(
    cashFlowBankData({
      firstMonth: '2026-11',
      spending: () => ({HOUSING_AND_UTILITIES: 98_765}),
    }),
  );
  await page.clock.setFixedTime(HOME_NOW);
  const release = await holdRequests(page, '**/newsreader-latin-opsz-normal*');
  const title = page.getByRole('heading', {level: 1, name: 'Housing and utilities'});
  const periods = categoryPeriods(page);
  const places = () => Promise.all([title, periods].map(boxOf));
  let before: Awaited<ReturnType<typeof places>> = [];
  try {
    await page.goto('/trends/categories/HOUSING_AND_UTILITIES', {waitUntil: 'commit'});
    await expect(periods).toBeVisible();
    before = await places();
  } finally {
    release();
  }
  await expect.poll(() => fontIsThere(page)).toBe(true);
  await nextFrames(page);
  expect(layoutShifts(before, await places())).toEqual([]);

  await page.getByRole('link', {name: 'Back to Trends'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Trends'})).toHaveCSS(
    'font-family',
    IN_TITLE_FONT,
  );
});

test('a title whose font comes late takes it when nothing moves', async ({page, bankData}) => {
  await page.setViewportSize({width: 390, height: 800});
  await bankData(cashFlowBankData({firstMonth: '2026-11'}));
  await page.clock.setFixedTime(HOME_NOW);
  const release = await holdRequests(page, '**/newsreader-latin-opsz-normal*');
  const title = page.getByRole('heading', {level: 1, name: 'Trends'});
  const tabs = page.getByRole('tablist', {name: 'Show'});
  let start = 0;
  try {
    await page.goto('/trends', {waitUntil: 'commit'});
    await expect(page.getByRole('button', {name: /^Period, /})).toBeVisible();
    await expect(title).not.toHaveCSS('font-family', IN_TITLE_FONT);
    start = (await boxOf(tabs)).y;
  } finally {
    release();
  }
  await expect(title).toHaveCSS('font-family', IN_TITLE_FONT);
  expect((await boxOf(tabs)).y).toBe(start);
});

test("once the app is saved on the device, a page waits for its title's font and starts in it", async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'WebKit saves no app under Playwright.');
  await page.setViewportSize({width: 320, height: 800});
  await bankData(cashFlowBankData({firstMonth: '2026-11'}));
  await page.clock.install({time: HOME_NOW});
  await page.goto('/trends');
  await page.clock.runFor(10_000);
  await waitForOfflineShell(page);
  await page.clock.pauseAt(HOME_NOW.getTime() + 600_000);
  await page.reload();
  await expect.poll(() => fontIsThere(page)).toBe(true);
  await page.clock.resume();
  await expect(page.getByRole('button', {name: /^Period, /})).toBeVisible();
  expect(await controlsPlace(page)).toBe('below');
});
