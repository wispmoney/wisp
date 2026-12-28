import type {Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {atLargeText, boxOf} from '../../utils/layout';
import {expectPeriodControlsFit} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const RING_ROOM = 4;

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
      before: left - box.left,
      after: box.right - right,
      isPressed: [left + 1, right - 1].map((x) =>
        element.contains(document.elementFromPoint(x, middle)),
      ),
    };
  });
  expect.soft(name.before).toBeGreaterThanOrEqual(RING_ROOM);
  expect.soft(name.after).toBeGreaterThanOrEqual(RING_ROOM);
  expect.soft(name.isPressed).toEqual([true, true]);
}

async function controlsPlace(page: Page) {
  const title = await boxOf(page.getByRole('heading', {level: 1, name: 'Trends'}));
  const previous = await boxOf(page.getByRole('button', {name: /^Previous /}));
  if (previous.y >= title.y + title.height) return 'below';
  expect.soft(previous.x).toBeGreaterThanOrEqual(title.x + title.width);
  return 'beside';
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
    for (const [address, name] of [
      ['', 'Nov 2026'],
      ['?period=2025-12-25&interval=custom&to=2026-01-24', '25 Dec –\n24 Jan 2026'],
      ['?period=2024-09-28&interval=custom&to=2025-09-28', "28 Sep '24 –\n28 Sep '25"],
    ]) {
      await page.goto(`/trends${address}`);
      const period = page.getByRole('button', {name: /^Period, /});
      await expect.soft(period).toContainText(name);
      expect.soft(await controlsPlace(page)).toBe(place);
      await expectPeriodControlsFit(page, width);
      await expectWholeNameInPeriodButton(page);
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
    expect(starts).toEqual([starts[0], starts[0], starts[0]]);
  });

test("the title row keeps its height when the title's font arrives after the page is drawn", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 800});
  await bankData(cashFlowBankData({firstMonth: '2026-11'}));
  await page.clock.setFixedTime(HOME_NOW);
  const release = await holdRequests(page, '**/newsreader-latin-opsz-normal*');
  const title = page.getByRole('heading', {level: 1, name: 'Trends'});
  const tabs = page.getByRole('tablist', {name: 'Show'});
  const widthOfTitle = () =>
    title.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getBoundingClientRect().width;
    });
  let before = {start: 0, width: 0};
  try {
    await page.goto('/trends', {waitUntil: 'commit'});
    await expect(page.getByRole('button', {name: /^Period, /})).toBeVisible();
    before = {start: (await boxOf(tabs)).y, width: await widthOfTitle()};
  } finally {
    release();
  }
  await expect.poll(widthOfTitle).toBeGreaterThan(before.width + 2);
  expect((await boxOf(tabs)).y).toBe(before.start);
});
