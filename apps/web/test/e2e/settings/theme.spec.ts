import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {expect, test} from '../../fixtures';
import {AppearanceSettingsPage} from '../../pages/appearance-settings.page';

test.use({storageState: VERIFIED_USER_AUTH_FILE});

async function expectSelected(page: AppearanceSettingsPage, selected: 'light' | 'dark' | 'system') {
  const options = {
    light: page.lightThemeButton,
    dark: page.darkThemeButton,
    system: page.systemThemeButton,
  };
  // The chosen tile also carries a primary-coloured edge, so it stands out without the tint.
  const primary = await page.page.evaluate(() => {
    const probe = document.createElement('span');
    probe.className = 'border border-primary';
    document.body.append(probe);
    const color = getComputedStyle(probe).borderTopColor;
    probe.remove();
    return color;
  });
  for (const [theme, option] of Object.entries(options)) {
    await expect(option).toHaveAttribute('aria-checked', String(theme === selected));
    if (theme === selected) await expect(option).toHaveCSS('border-top-color', primary);
    else await expect(option).not.toHaveCSS('border-top-color', primary);
  }
}

test.describe('Theme Switcher', () => {
  test.beforeEach(async ({appearanceSettingsPage}) => {
    await appearanceSettingsPage.navigate();
  });

  test('should follow the system theme by default', async ({page, appearanceSettingsPage}) => {
    await page.evaluate(() => localStorage.removeItem('vite-ui-theme'));
    await page.emulateMedia({colorScheme: 'light'});
    await page.reload();

    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/light/);
    await expectSelected(appearanceSettingsPage, 'system');
    await expect(appearanceSettingsPage.themeOptions).toHaveText(['Light', 'Dark', 'System']);
    const previewShapes = () =>
      appearanceSettingsPage.themeOptions.evaluateAll((options) =>
        options.map((option) => {
          const box = option.querySelector('[aria-hidden="true"]')!.getBoundingClientRect();
          return box.width > box.height ? 'landscape' : 'portrait';
        }),
      );
    await page.setViewportSize({width: 1280, height: 800});
    await expect.poll(previewShapes).toEqual(['landscape', 'landscape', 'landscape']);
    // The desktop preview draws the shell's layers: its content card sits a step lighter than its page.
    const layerBrightness = () =>
      page.getByRole('radio', {name: 'Light'}).evaluate((option) => {
        const miniature = option.querySelector('[aria-hidden="true"] > span')!;
        const content = miniature.querySelector(':scope > span > span:nth-child(2)')!;
        return [miniature, content].map((layer) => {
          const [r, g, b] = getComputedStyle(layer)
            .backgroundColor.match(/[\d.]+/g)!
            .map(Number);
          return (r + g + b) / 3;
        });
      });
    const [lightPage, lightContent] = await layerBrightness();
    expect(lightContent).toBeGreaterThan(lightPage);
    await page.setViewportSize({width: 390, height: 844});
    await expect.poll(previewShapes).toEqual(['portrait', 'portrait', 'portrait']);
    const pageBrightness = (name: string) =>
      page.getByRole('radio', {name}).evaluate((option) => {
        const miniature = option.querySelector('[aria-hidden="true"] > span')!;
        const [r, g, b] = getComputedStyle(miniature)
          .backgroundColor.match(/[\d.]+/g)!
          .map(Number);
        return (r + g + b) / 3;
      });
    expect(await pageBrightness('Light')).toBeGreaterThan(200);
    expect(await pageBrightness('Dark')).toBeLessThan(60);
  });

  test('should switch to light theme', async ({appearanceSettingsPage}) => {
    await appearanceSettingsPage.lightThemeButton.click();

    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/light/);
    expect(await appearanceSettingsPage.getStoredTheme()).toBe('light');
    await expectSelected(appearanceSettingsPage, 'light');

    await appearanceSettingsPage.lightThemeButton.click();
    await expectSelected(appearanceSettingsPage, 'light');
    expect(await appearanceSettingsPage.getStoredTheme()).toBe('light');
  });

  test('should switch to dark theme, toasts included, over a light system theme', async ({
    page,
    appearanceSettingsPage,
    accountSettingsPage,
  }) => {
    await page.emulateMedia({colorScheme: 'light'});
    await appearanceSettingsPage.lightThemeButton.click();
    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/light/);
    await appearanceSettingsPage.darkThemeButton.click();

    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/dark/);
    expect(await appearanceSettingsPage.getStoredTheme()).toBe('dark');
    await expectSelected(appearanceSettingsPage, 'dark');
    await page.reload();
    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/dark/);
    await expectSelected(appearanceSettingsPage, 'dark');

    // A refused save raises a toast without changing the shared account.
    await page.route('**/accounts/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({status: 429, json: {retryAfterSeconds: 30}})
        : route.fallback(),
    );
    await accountSettingsPage.navigate();
    await accountSettingsPage.changeName('Example Name');
    await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
    await expect(page.locator('[data-sonner-toaster]')).toHaveAttribute(
      'data-sonner-theme',
      'dark',
    );
  });

  test('should switch to system theme', async ({page, appearanceSettingsPage}) => {
    // Start from dark with a light system preference, so following the system is observable.
    await page.emulateMedia({colorScheme: 'light'});
    await appearanceSettingsPage.darkThemeButton.click();
    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/dark/);

    await appearanceSettingsPage.systemThemeButton.click();

    await expect(appearanceSettingsPage.htmlElement).toHaveClass(/light/);
    expect(await appearanceSettingsPage.getStoredTheme()).toBe('system');
    await expectSelected(appearanceSettingsPage, 'system');
  });
});
