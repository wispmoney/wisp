import type {Page} from '@playwright/test';

import {expect, profileSettings, test} from '../../fixtures';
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

test.describe('Theme Switcher', () => {
  test.beforeEach(async ({page, freshAccount: _account}) => {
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

    await page.goto('/settings/profile');
    await profileSettings(page).rename('Example Name');
    await expect(toasts(page)).toHaveText('Name saved.');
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
