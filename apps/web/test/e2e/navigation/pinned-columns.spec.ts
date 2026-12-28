import type {Locator, Page} from '@playwright/test';

import {cashFlowBankData} from '../../data/home-bank-data.data';
import {HOME_NOW} from '../../data/home-history.data';
import {addDataPage, expect, test} from '../../fixtures';
import {atLargeText, atUsualText, boxOf} from '../../utils/layout';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const pinnedAround = (part: Locator) =>
  part.locator(
    'xpath=ancestor-or-self::*[contains(concat(" ", @class, " "), "sticky") or contains(@class, "step-lead")][1]',
  );

const scrollBy = (part: Locator, by: number) =>
  part.evaluate((element, top) => {
    const scroller = element.closest('[data-page-scroller]') ?? document.scrollingElement!;
    scroller.scrollTop = top;
    return scroller.scrollTop;
  }, by);

const makeLongEnoughToScroll = (pinned: Locator) =>
  pinned.evaluate((element) => (element.parentElement!.style.minHeight = '300vh'));

async function expectStays(page: Page, part: Locator) {
  await expect(part).toBeVisible();
  const pinned = pinnedAround(part);
  await expect(pinned).toHaveCSS('position', 'sticky');
  const start = await boxOf(part);
  await scrollBy(part, 9999);
  expect((await boxOf(part)).y, 'at the end of the page').toBeCloseTo(start.y, 0);
  await scrollBy(part, 0);
  await makeLongEnoughToScroll(pinned);
  for (const atSize of [atUsualText, atLargeText])
    await atSize(page, async () => {
      const {y} = await boxOf(part);
      for (const by of [30, 300]) {
        expect(await scrollBy(part, by)).toBe(by);
        expect((await boxOf(part)).y, `scrolled by ${by}`).toBeCloseTo(y, 0);
      }
      await scrollBy(part, 0);
    });
}

const PAGES: [name: string, path: string, part: (page: Page) => Locator][] = [
  ['Settings', '/settings/profile', (page) => page.getByRole('heading', {name: 'Settings'})],
  ['Help', '/help', (page) => page.getByRole('navigation', {name: 'On this page'})],
  ['the start of Add data', '/add-data', (page) => addDataPage(page).start],
  [
    'an import step',
    '/add-data?step=file',
    (page) => addDataPage(page).root.getByRole('heading', {level: 1}),
  ],
];

for (const height of [650, 1000]) {
  for (const [name, path, part] of PAGES)
    test(`in a window ${height}px high the part beside the page stays where it starts on ${name}`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width: 1480, height});
      await bankData(cashFlowBankData());
      await page.clock.setFixedTime(HOME_NOW);
      await page.goto(path);
      await expectStays(page, part(page));
    });

  test.describe(`signed out, ${height}px high`, () => {
    test.use({storageState: {cookies: [], origins: []}});

    test(`the title of the first step of a visit and the privacy notice's sections stay where they start in a window ${height}px high`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1480, height});
      await page.goto('/login');
      await expectStays(page, page.getByRole('heading', {level: 1}));
      await page.goto('/privacy');
      await expectStays(page, page.getByRole('navigation', {name: 'On this page'}));
    });
  });
}
