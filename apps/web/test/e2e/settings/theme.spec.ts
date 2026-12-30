import type {Page} from '@playwright/test';

import {OTHER_PASSWORD} from '../../data/auth.data';
import {expect, loginSettings, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {expectTheme, storeTheme} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {toasts} from '../../utils/toasts';

const themeOption = (page: Page, name: string) => page.getByRole('radio', {name, exact: true});
const storedTheme = (page: Page) => page.evaluate(() => localStorage.getItem('vite-ui-theme'));

async function expectSelected(page: Page, selected: 'Light' | 'Dark' | 'System') {
  for (const theme of ['Light', 'Dark', 'System']) {
    const option = themeOption(page, theme);
    await expect(option).toHaveAttribute('aria-checked', String(theme === selected));
    await expect(option.locator('[data-picture] > span')).toBeVisible({
      visible: theme === selected,
    });
  }
}

const pageColour = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

test.describe('Opening Wisp signed out', () => {
  // Playwright: page.route never sees what a service worker serves.
  test.use({serviceWorkers: 'block'});

  for (const {device, chosen, choose, shown} of [
    {device: 'dark', chosen: 'no', choose: () => Promise.resolve(), shown: 'dark'},
    {device: 'light', chosen: 'no', choose: () => Promise.resolve(), shown: 'light'},
    {
      device: 'light',
      chosen: 'dark',
      choose: (page: Page) => storeTheme(page, 'dark'),
      shown: 'dark',
    },
    {
      device: 'dark',
      chosen: 'light',
      choose: (page: Page) => storeTheme(page, 'light'),
      shown: 'light',
    },
  ] as const) {
    test(`has the ${shown} background before its code and the session check arrive, on a ${device} device with ${chosen} theme chosen`, async ({
      page,
    }) => {
      await page.emulateMedia({colorScheme: device});
      await choose(page);
      const sendCode = await holdRequests(page, '**/assets/*.js');
      const answerSession = await holdRequests(page, '**/accounts/me');

      await page.goto('/login', {waitUntil: 'commit'});
      await expect(page.locator('html')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const first = await pageColour(page);
      sendCode();
      await expect.poll(() => answerSession.held.length).toBe(1);
      expect(await pageColour(page)).toBe(first);
      answerSession();

      await expect(page.getByRole('heading', {level: 1})).toBeVisible();
      await expectTheme(page, shown);
      const drawsNativeParts = {dark: 'dark', light: 'normal'}[shown];
      await expect(page.locator('html')).toHaveCSS('color-scheme', drawsNativeParts);
      expect(await pageColour(page)).toBe(first);
    });
  }

  test('has the background of a dark device without an error when the browser denies storage', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', ({message}) => errors.push(message));
    await page.emulateMedia({colorScheme: 'dark'});
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('Denied', 'SecurityError');
        },
      });
    });
    await holdRequests(page, '**/assets/*.js');

    await page.goto('/login', {waitUntil: 'commit'});

    await expectTheme(page, 'dark');
    expect(errors).toEqual([]);
  });
});

test.describe('Theme Switcher', () => {
  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.goto('/settings/preferences');
  });

  test('should follow the system theme by default', async ({page}) => {
    await page.evaluate(() => localStorage.removeItem('vite-ui-theme'));
    await page.emulateMedia({colorScheme: 'light'});
    await page.reload();

    await expect(page.locator('html')).toHaveClass(/light/);
    await expectSelected(page, 'System');
    await expect(page.getByRole('radiogroup', {name: 'Theme'}).getByRole('radio')).toHaveText([
      'Light',
      'Dark',
      'System',
    ]);
  });

  test('a theme can be chosen offline', async ({page}) => {
    await themeOption(page, 'Light').click();
    await page.context().setOffline(true);
    await themeOption(page, 'Dark').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await storedTheme(page)).toBe('dark');
    await expectSelected(page, 'Dark');
  });

  test('should switch to light theme', async ({page}) => {
    await themeOption(page, 'Light').click();

    await expect(page.locator('html')).toHaveClass(/light/);
    expect(await storedTheme(page)).toBe('light');
    await expectSelected(page, 'Light');

    await themeOption(page, 'Light').click();
    await expectSelected(page, 'Light');
    expect(await storedTheme(page)).toBe('light');
  });

  test('should switch to dark theme, messages included, over a light system theme', async ({
    page,
    freshAccount,
  }) => {
    await page.emulateMedia({colorScheme: 'light'});
    await themeOption(page, 'Light').click();
    await expect(page.locator('html')).toHaveClass(/light/);
    await themeOption(page, 'Dark').click();

    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await storedTheme(page)).toBe('dark');
    await expectSelected(page, 'Dark');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expectSelected(page, 'Dark');

    await page.goto('/settings/login');
    await loginSettings(page).changePasswordTo(freshAccount.password, OTHER_PASSWORD);
    await expect(toasts(page)).toHaveText('Password changed.');
    await expect(toasts(page)).toHaveCSS('background-color', await themeColour(page, 'ink'));
  });

  test('should switch to system theme', async ({page}) => {
    await page.emulateMedia({colorScheme: 'light'});
    await themeOption(page, 'Dark').click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await themeOption(page, 'System').click();

    await expect(page.locator('html')).toHaveClass(/light/);
    expect(await storedTheme(page)).toBe('system');
    await expectSelected(page, 'System');
  });
});
