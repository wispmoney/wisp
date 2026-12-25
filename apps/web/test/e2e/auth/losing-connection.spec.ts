import type {Locator, Page} from '@playwright/test';

import {UNKNOWN_TOKEN} from '../../data/auth.data';
import {
  API_URL,
  expect,
  loginForm,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {holdRequests, loseConnection} from '../../utils/api-mocks';
import {runClock} from '../../utils/clock';
import {boxOf, expectTheme, storeTheme} from '../../utils/layout';
import {refocus, unreachableHeading} from '../../utils/saved-data';

const SECRET = 'example-password-1';

const FORMS: {path: string; fields: (page: Page) => [Locator, string][]}[] = [
  {
    path: '/login',
    fields: (page) => [
      [loginForm(page).email, 'user@example.com'],
      [loginForm(page).password, SECRET],
    ],
  },
  {
    path: '/signup',
    fields: (page) => [
      [signupForm(page).email, 'user@example.com'],
      [signupForm(page).password, SECRET],
    ],
  },
  {
    path: '/verify-email?email=user@example.com',
    fields: (page) => [[verifyEmailForm(page).code, '123456']],
  },
  {
    path: '/reset-password',
    fields: (page) => [[loginForm(page).email, 'user@example.com']],
  },
  {
    path: `/reset-password?token=${UNKNOWN_TOKEN}&email=user@example.com`,
    fields: (page) => [[page.getByLabel('New password', {exact: true}), SECRET]],
  },
];

for (const {path, fields} of FORMS)
  test(`${path.replace(UNKNOWN_TOKEN, 'token')} keeps what was typed when the connection goes and comes back`, async ({
    page,
    context,
  }) => {
    await page.goto(path);
    const typed = fields(page);
    for (const [field, value] of typed) await field.fill(value);
    await context.setOffline(true);
    await refocus(page);
    for (const [field, value] of typed) await expect(field).toHaveValue(value);
    const checked = page.waitForResponse(`${API_URL}/accounts/me`);
    await context.setOffline(false);
    await refocus(page);
    await checked;
    for (const [field, value] of typed) await expect(field).toHaveValue(value);
    await expect(unreachableHeading(page)).toHaveCount(0);
  });

test.describe('opening Wisp while it is out of reach', () => {
  test.use({serviceWorkers: 'block'});

  test("Try again is busy at the same size while it asks, and Wisp's page follows by itself once it answers", async ({
    page,
  }) => {
    await storeTheme(page, 'dark');
    await page.clock.install();
    let isGone = true;
    for (const endpoint of ['accounts/me', 'health'])
      await loseConnection(page, `${API_URL}/${endpoint}`, {when: () => isGone});
    await page.goto('/login');
    await expect(unreachableHeading(page)).toBeVisible();
    await expectTheme(page, 'dark');
    await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);
    const tryAgain = page.getByRole('main').getByRole('button');
    await expect(tryAgain).toHaveAccessibleName('Try again');
    const idle = await boxOf(tryAgain);
    const release = await holdRequests(page, new RegExp(`^${API_URL}/(accounts/me|health)$`));
    try {
      await tryAgain.click();
      await expect(tryAgain).toHaveAttribute('aria-busy', 'true');
      await expect(unreachableHeading(page)).toBeVisible();
      expect(await boxOf(tryAgain)).toEqual(idle);
    } finally {
      release();
    }
    await expect(tryAgain).not.toHaveAttribute('aria-busy');
    isGone = false;
    await runClock(page, 10_000);
    await expect(loginForm(page).heading).toBeVisible();
    await expect(sidebar(page).navigation).toHaveCount(0);
  });
});
