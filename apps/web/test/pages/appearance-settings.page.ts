import {Locator, Page} from '@playwright/test';

export class AppearanceSettingsPage {
  readonly page: Page;
  readonly themeOptions: Locator;
  readonly lightThemeButton: Locator;
  readonly darkThemeButton: Locator;
  readonly systemThemeButton: Locator;
  readonly logoStyleOptions: Locator;
  readonly categoryColoursButton: Locator;
  readonly brandColoursButton: Locator;
  readonly htmlElement: Locator;

  constructor(page: Page) {
    this.page = page;
    this.themeOptions = page.getByRole('radiogroup', {name: 'Theme'}).getByRole('radio');
    this.lightThemeButton = page.getByRole('radio', {name: 'Light'});
    this.darkThemeButton = page.getByRole('radio', {name: 'Dark'});
    this.systemThemeButton = page.getByRole('radio', {name: 'System'});
    this.logoStyleOptions = page
      .getByRole('radiogroup', {name: 'Merchant logos'})
      .getByRole('radio');
    this.categoryColoursButton = page.getByRole('radio', {name: 'Category colours'});
    this.brandColoursButton = page.getByRole('radio', {name: 'Brand colours'});
    this.htmlElement = page.locator('html');
  }

  async navigate() {
    await this.page.goto('/settings/appearance');
  }

  async getStoredTheme() {
    return this.page.evaluate(() => localStorage.getItem('vite-ui-theme'));
  }
}
