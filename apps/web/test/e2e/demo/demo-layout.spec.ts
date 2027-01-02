import type {Locator, Page} from '@playwright/test';
import {DEMO_ERROR_COPY} from '@wisp/contracts';

import {addDataPage, expect, test, transactionRow} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {demoStrip, startButton, startDemo} from '../../utils/demo';
import {focusedOutlineFaults} from '../../utils/focus';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTextInside,
  expectTheme,
  layoutShifts,
  pageScroller,
  pressableHeight,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {offlineStatus} from '../../utils/saved-data';

const {title} = DEMO_ERROR_COPY.needs_real_account;

const firstUnderStrip = (page: Page) =>
  page.viewportSize()!.width < 1000
    ? page.getByRole('heading', {name: 'Transactions', level: 1})
    : page.getByRole('banner');

const openTallLayer = (page: Page) =>
  page.viewportSize()!.width < 1000
    ? transactionRow(page, 'QR Payment 8841').open.click()
    : page.getByRole('button', {name: 'Search', exact: true}).click();

async function wordsBeside(first: Locator, second: Locator) {
  const [one, other] = [await boxOf(first), await boxOf(second)];
  return one.y < other.y + other.height && other.y < one.y + one.height;
}

async function expectOnTop(page: Page, where: string) {
  const strip = demoStrip(page);
  const {width} = page.viewportSize()!;
  expect(await boxOf(strip), where).toMatchObject({x: 0, y: 0, width});
  await expectTextInside(strip);
  expect(await strip.innerText(), where).toMatch(/^Demo\n/);
  expect(
    await wordsBeside(strip.getByText('Demo', {exact: true}), strip.getByRole('button')),
    where,
  ).toBe(true);
}

async function expectWhole(page: Page, where: string) {
  await expectOnTop(page, where);
  const strip = demoStrip(page);
  const {width} = page.viewportSize()!;
  for (const action of [
    strip.getByRole('link', {name: 'Sign up free'}),
    strip.getByRole('button', {name: 'Leave demo'}),
  ]) {
    await action.focus();
    expect(await focusedOutlineFaults(page), where).toEqual([]);
    expect(await pressableHeight(action), where).toBeGreaterThanOrEqual(width < 1000 ? 43 : 28);
  }
}

const IN_DEMO: [string, (page: Page) => Promise<void>][] = [
  ['/', (page) => expect(page.getByRole('heading', {name: 'Latest transactions'})).toBeVisible()],
  ['/settings/login', (page) => expect(page.getByText('This device')).toBeVisible()],
  ['/settings/preferences', (page) => expect(page.getByText(title)).toBeVisible()],
  ['/settings/notifications', (page) => expect(page.getByText(title)).toBeVisible()],
  ['/add-data?step=find', (page) => expect(addDataPage(page).heading(title)).toBeVisible()],
  [
    '/add-data?step=file&bank=ing-nl',
    (page) => expect(addDataPage(page).heading('Get your file from ING')).toBeVisible(),
  ],
];

for (const {width, theme} of [
  {width: 320, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 1000, theme: 'dark'},
  {width: 1440, theme: 'light'},
] as const) {
  test.describe(`at ${width}px in ${theme}`, () => {
    test.use({viewport: {width, height: width < 640 ? 740 : 900}, hasTouch: width < 1000});

    test('the demo and each place that needs a real account fit, also with 150% text, and pass the accessibility scan', async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await storeTheme(page, theme);
      const check = async () => {
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);
        await atLargeText(page, () => expectNoHorizontalOverflow(page));
      };
      const checkLine = (where: string) =>
        atLargeText(page, async () => {
          await expectWhole(page, `${where} with 150% text`);
          const size = await demoStrip(page).evaluate((line) =>
            parseFloat(getComputedStyle(line).fontSize),
          );
          expect(size, where).toBeGreaterThanOrEqual(width < 1000 ? 12.8 : 19.2);
        });

      for (const path of ['/demo', '/demo?ended=true']) {
        await page.goto(path);
        await expect(page.getByRole('main').getByRole('button')).toBeVisible();
        await expectTheme(page, theme);
        await check();
      }

      await startDemo(page);
      for (const [path, showing] of IN_DEMO) {
        await page.goto(path);
        await showing(page);
        await expectLoaded(page);
        await expect(demoStrip(page)).toBeVisible();
        await expectWhole(page, path);
        await check();
        await checkLine(path);
      }
      await page.goto('/');
      await expect(page.getByRole('heading', {name: 'Latest transactions'})).toBeVisible();
      await expectLoaded(page);
      const heightAt = async (at: typeof atUsualText) => {
        let height = 0;
        await at(page, async () => void ({height} = await boxOf(demoStrip(page))));
        return height;
      };
      const online = [await heightAt(atUsualText), await heightAt(atLargeText)];
      await page.context().setOffline(true);
      await expect(demoStrip(page).getByText('Connect to leave')).toBeVisible();
      expect([await heightAt(atUsualText), await heightAt(atLargeText)]).toEqual(online);
      for (const at of [atUsualText, atLargeText])
        await at(page, async () => {
          await expect(offlineStatus(page)).toBeVisible();
          await expectOnTop(page, 'offline');
          await expectNoHorizontalOverflow(page);
        });
      await page.context().setOffline(false);
      await page.goto('/settings/login?form=change-email');
      await expect(page.getByRole('dialog').getByText(title)).toBeVisible();
      await expectLoaded(page);
      await check();
    });

    test('the strip stays above the bar, the title and Back while the page scrolls, in both themes, and a tall sheet stays under it', async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await startDemo(page);
      for (const shown of ['light', 'dark'] as const) {
        await storeTheme(page, shown);
        for (const [path, below] of [
          ['/transactions', firstUnderStrip(page)],
          ['/add-data', page.getByRole('button', {name: 'Home'})],
        ] as const) {
          await page.goto(path);
          await expectTheme(page, shown);
          await expect(below).toBeVisible();
          await expectLoaded(page);
          const strip = await boxOf(demoStrip(page));
          expect(strip).toMatchObject({x: 0, y: 0, width, height: width < 1000 ? 44 : 36});
          expect((await boxOf(below)).y).toBeGreaterThanOrEqual(strip.height);
          await expectAccessible(page);
          await wheelPage(pageScroller(page), 300);
          expect(layoutShifts(strip, await boxOf(demoStrip(page)))).toEqual([]);
        }
        await page.goto('/transactions');
        await openTallLayer(page);
        await animationsSettled(page.getByRole('dialog'));
        const sheet = await boxOf(page.getByRole('dialog'));
        expect(sheet.y).toBeGreaterThanOrEqual((await boxOf(demoStrip(page))).height);
      }
    });

    test('the question to someone logged in fits, also with 150% text', async ({
      page,
      freshAccount,
    }) => {
      await storeTheme(page, theme);
      await page.goto('/demo');
      const email = freshAccount.email.toLowerCase();
      await expect(page.getByRole('main').getByText(email, {exact: true})).toBeVisible();
      await expect(page.getByRole('button', {name: 'Log out and try the demo'})).toBeVisible();
      await expect(startButton(page)).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, () => expectNoHorizontalOverflow(page));
    });
  });
}

for (const {width, stays, what} of [
  {width: 390, stays: false, what: 'scrolls away with'},
  {width: 1200, stays: true, what: 'stays above'},
])
  test(`in a window ${width}px wide and under 300px high, the strip comes first and ${what} the navigation`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 280});
    await startDemo(page);
    for (const [path, next] of [
      ['/transactions', page.getByRole('navigation', {name: 'Primary'})],
      ['/settings/preferences', page.getByText('Preferences').first()],
      ['/add-data', page.getByRole('button', {name: 'Home'})],
    ] as const) {
      await page.goto(path);
      await expect(next).toBeVisible();
      await expectLoaded(page);
      const strip = await boxOf(demoStrip(page));
      expect(strip, path).toMatchObject({x: 0, y: 0, width});
      expect((await boxOf(next)).y, path).toBeGreaterThanOrEqual(strip.height);
      await wheelPage(pageScroller(page), 300);
      const {y} = await boxOf(demoStrip(page));
      expect(y > -strip.height, path).toBe(stays);
    }
  });
