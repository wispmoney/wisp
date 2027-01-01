import type {Page} from '@playwright/test';
import {DEMO_ERROR_COPY} from '@wisp/contracts';

import {addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {demoLine, signUpFree, startButton, startDemo} from '../../utils/demo';
import {focusedOutlineFaults} from '../../utils/focus';
import {
  atLargeText,
  atUsualText,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  pressableHeight,
  storeTheme,
} from '../../utils/layout';
import {offlineStatus} from '../../utils/saved-data';

const {title} = DEMO_ERROR_COPY.needs_real_account;

async function expectWhole(page: Page, where: string) {
  const link = signUpFree(page).first();
  const reach = page.viewportSize()!.width < 1000 ? 43 : 28;
  await link.focus();
  expect(await focusedOutlineFaults(page), where).toEqual([]);
  expect(await pressableHeight(link), where).toBeGreaterThanOrEqual(reach);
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
          const size = await demoLine(page).evaluate((line) =>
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
        await expect(demoLine(page)).toBeVisible();
        await expectWhole(page, path);
        await check();
        await checkLine(path);
      }
      await page.goto('/');
      await expectLoaded(page);
      await page.context().setOffline(true);
      for (const at of [atUsualText, atLargeText])
        await at(page, async () => {
          await expect(offlineStatus(page)).toBeVisible();
          await expectWhole(page, 'offline');
          await expectNoHorizontalOverflow(page);
        });
      await page.context().setOffline(false);
      await page.goto('/settings/login?form=change-email');
      await expect(page.getByRole('dialog').getByText(title)).toBeVisible();
      await expectLoaded(page);
      await check();
    });

    test('the question to someone logged in fits, also with 150% text', async ({
      page,
      freshAccount: _account,
    }) => {
      await storeTheme(page, theme);
      await page.goto('/demo');
      await expect(page.getByRole('button', {name: 'Log out and try the demo'})).toBeVisible();
      await expect(startButton(page)).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, () => expectNoHorizontalOverflow(page));
    });
  });
}
