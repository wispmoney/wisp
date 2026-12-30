import type {Locator, Page} from '@playwright/test';

import {cashFlowBankData} from '../../data/home-bank-data.data';
import {HOME_NOW} from '../../data/home-history.data';
import {addDataPage, expect, settingsDialog, statementImport, test} from '../../fixtures';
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
  for (const atSize of [atUsualText, atLargeText])
    await atSize(page, async () => {
      const {y} = await boxOf(part);
      await scrollBy(part, 9999);
      expect((await boxOf(part)).y, 'at the end of the page').toBeCloseTo(y, 0);
      await scrollBy(part, 0);
    });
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

const loopErrors = (page: Page) =>
  page.evaluate(() => (window as unknown as {sizeErrors: string[]}).sizeErrors);

test.beforeEach(({page}) =>
  page.addInitScript(() => {
    const sizeErrors: string[] = [];
    Object.assign(window, {sizeErrors});
    window.addEventListener('error', ({message}) => sizeErrors.push(message));
  }),
);

const PAGES: [name: string, path: string, part: (page: Page) => Locator][] = [
  ['Settings', '/settings/preferences', (page) => page.getByRole('heading', {name: 'Settings'})],
  [
    'Settings, the link back,',
    '/settings/login',
    (page) => settingsDialog(page).root.getByRole('button', {name: 'Home', exact: true}),
  ],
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
      expect(await loopErrors(page)).toEqual([]);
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
      const sections = page.getByRole('navigation', {name: 'On this page'});
      await expectStays(page, sections);
      await page.setViewportSize({width: 1480, height: 360});
      const {y, height: shown} = await boxOf(sections);
      expect(360 - y - shown, 'a long list ends as far from the window as the page').toBe(24);
    });
  });
}

test("a step's title column stays where it starts to the end of the page when it fits the window at 150% text, else scrolls along from the first pixel with every focused control in view", async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1000, height: 650});
  await page.goto('/accounts');
  await statementImport(page).open();
  const {root, heading} = addDataPage(page);
  const title = heading('Get your file from your bank');
  await expect(title).toBeFocused();
  await atLargeText(page, async () => {
    const start = await boxOf(title);
    await scrollBy(title, 9999);
    expect((await boxOf(title)).y).toBeCloseTo(start.y, 0);
    await scrollBy(title, 0);

    await page.setViewportSize({width: 1000, height: 490});
    const top = await boxOf(title);
    expect(await scrollBy(title, 1)).toBe(1);
    expect((await boxOf(title)).y).toBeCloseTo(top.y - 1, 0);
    expect(await scrollBy(title, 60)).toBe(60);
    expect((await boxOf(title)).y).toBeCloseTo(top.y - 60, 0);
    await scrollBy(title, 0);
    await title.focus();
    for (const name of [/^Choose files/, 'Which files can Wisp read?']) {
      await page.keyboard.press('Tab');
      const control = root.getByRole('button', {name});
      await expect(control).toBeFocused();
      await expect(control).toBeInViewport({ratio: 1});
    }
  });
});

test('the button row under a title stays put with it when both fit the window, else both scroll along from the first pixel', async ({
  page,
  bankData,
}) => {
  await bankData({
    bankName: 'Example Bank',
    syncStatus: 'SUCCEEDED',
    accounts: Array.from({length: 14}, (_, index) => ({name: `Example account ${index + 1}`})),
  });
  await page.setViewportSize({width: 1000, height: 650});
  await page.goto('/add-data?step=returned&result=connected&country=NL&bank=Example%20Bank');
  const {root, heading} = addDataPage(page);
  const title = heading('Example Bank connected');
  const button = root.getByRole('button', {name: /^(Go|Back) to /});
  await expect(root.getByRole('list', {name: 'Accounts'}).getByRole('listitem')).toHaveCount(14);
  const places = async () => [(await boxOf(title)).y, (await boxOf(button)).y].map(Math.round);
  const start = await places();
  await scrollBy(title, 9999);
  expect(await places()).toEqual(start);
  await scrollBy(title, 0);

  await page.setViewportSize({width: 1000, height: 490});
  await atLargeText(page, async () => {
    const top = await places();
    for (const by of [1, 60]) {
      expect(await scrollBy(title, by)).toBe(by);
      expect(await places()).toEqual(top.map((y) => y - by));
    }
    await button.focus();
    await expect(button).toBeInViewport({ratio: 1});
  });
});
