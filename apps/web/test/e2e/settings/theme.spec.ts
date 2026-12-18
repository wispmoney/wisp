import type {Page} from '@playwright/test';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {expect, profileSettings, test} from '../../fixtures';

test.use({storageState: VERIFIED_USER_AUTH_FILE});

const themeOption = (page: Page, name: string) => page.getByRole('radio', {name, exact: true});
const storedTheme = (page: Page) => page.evaluate(() => localStorage.getItem('vite-ui-theme'));

async function expectSelected(page: Page, selected: 'Light' | 'Dark' | 'System') {
  for (const theme of ['Light', 'Dark', 'System']) {
    const option = themeOption(page, theme);
    await expect(option).toHaveAttribute('aria-checked', String(theme === selected));
    const fill = expect.poll(() =>
      option.evaluate((element) => getComputedStyle(element).backgroundColor),
    );
    if (theme === selected) await fill.not.toBe('rgba(0, 0, 0, 0)');
    else await fill.toBe('rgba(0, 0, 0, 0)');
  }
}

test.describe('Theme Switcher', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/settings/appearance');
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

  test('should switch to light theme', async ({page}) => {
    await themeOption(page, 'Light').click();

    await expect(page.locator('html')).toHaveClass(/light/);
    expect(await storedTheme(page)).toBe('light');
    await expectSelected(page, 'Light');

    await themeOption(page, 'Light').click();
    await expectSelected(page, 'Light');
    expect(await storedTheme(page)).toBe('light');
  });

  test('should switch to dark theme, toasts included, over a light system theme', async ({
    page,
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

    await page.route('**/accounts/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({status: 429, json: {retryAfterSeconds: 30}})
        : route.fallback(),
    );
    await page.goto('/settings/profile');
    await profileSettings(page).rename('Example Name');
    await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
    await expect(page.locator('[data-sonner-toaster]')).toHaveAttribute(
      'data-sonner-theme',
      'dark',
    );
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
