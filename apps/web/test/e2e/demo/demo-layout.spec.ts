import type {Page} from '@playwright/test';
import {DEMO_ERROR_COPY} from '@wisp/contracts';

import {addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {demoLine, startButton, startDemo} from '../../utils/demo';
import {
  atLargeText,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  isUncovered,
  storeTheme,
} from '../../utils/layout';

const signUpFree = (page: Page) =>
  page.getByRole('link', {name: 'Sign up free', exact: true}).filter({visible: true});
const {title} = DEMO_ERROR_COPY.needs_real_account;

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
    test.use({viewport: {width, height: width < 640 ? 740 : 900}});

    test('the demo and each place that needs a real account fit, also with 150% text, and pass the accessibility scan', async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await storeTheme(page, theme);
      const check = async () => {
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);
        await atLargeText(page, () => expectNoHorizontalOverflow(page));
      };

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
        expect(await isUncovered(signUpFree(page).first()), path).toBe(true);
        await check();
      }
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
