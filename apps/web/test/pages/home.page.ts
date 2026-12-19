import {Locator, Page, expect} from '@playwright/test';

export class HomePage {
  readonly page: Page;
  readonly accountName: Locator;
  readonly accountEmail: Locator;
  readonly navigation: Locator;
  readonly settingsLink: Locator;
  readonly logOutButton: Locator;
  readonly welcomeToastTitle: Locator;
  readonly welcomeToastDescription: Locator;
  readonly alreadyVerifiedToastTitle: Locator;
  readonly emptyStateTitle: Locator;
  readonly chooseBankButton: Locator;
  readonly spending: Locator;
  readonly spendingFigure: Locator;
  readonly spendingDelta: Locator;
  readonly chart: Locator;
  readonly heldBack: Locator;
  readonly balance: Locator;
  readonly yearTable: Locator;
  readonly title: Locator;

  constructor(page: Page) {
    this.page = page;
    this.accountName = page.getByTestId('current-account-name');
    this.accountEmail = page.getByTestId('current-account-email');
    this.navigation = page.getByTestId('app-nav');
    this.settingsLink = page.getByTestId('profile-button').filter({visible: true});
    this.logOutButton = page.getByTestId('log-out-button');
    this.welcomeToastTitle = page.getByText('Welcome to Wisp!');
    this.welcomeToastDescription = page.getByText('Your email has been verified.');
    this.alreadyVerifiedToastTitle = page.getByText('Your email has already been verified.');
    this.emptyStateTitle = page.getByRole('heading', {
      name: 'See where your money goes, from one bank statement',
    });
    this.chooseBankButton = page.getByRole('main').getByRole('button', {name: 'Choose your bank'});
    this.spending = page.getByTestId('spending');
    this.spendingFigure = this.spending.getByTestId('spending-figure');
    this.spendingDelta = this.spending.getByTestId('spending-delta');
    this.chart = this.spending.getByRole('slider');
    this.heldBack = this.spending.getByTestId('held-back');
    this.balance = page.getByTestId('balance').filter({visible: true});
    this.yearTable = page.getByRole('region', {name: 'Year by year'});
    this.title = page.getByRole('main').getByRole('heading', {level: 1, name: 'Home', exact: true});
  }

  section(name: string) {
    return this.page.getByRole('main').getByRole('region', {name, exact: true});
  }

  /**
   * WebKit: aborts a lazy import when the page is left before it has loaded.
   */
  async expectToBeOnPage() {
    const url = '/';
    await this.page.waitForURL(url);
    await expect(this.page).toHaveURL(url);
    await expect(this.title).toBeAttached();
  }

  async expectWelcomeMessage() {
    await expect(this.welcomeToastTitle).toBeVisible();
    await expect(this.welcomeToastDescription).toBeVisible();
  }

  async openProfile() {
    await this.settingsLink.click();
    await expect(this.page).toHaveURL(/\/settings\/profile$/);
  }

  async expectUserLoggedIn() {
    await this.openProfile();
    await expect(this.accountEmail).toBeVisible();
  }

  async logOut() {
    if (!(await this.page.getByTestId('settings-dialog').isVisible()))
      await this.settingsLink.click();
    await this.logOutButton.click();
  }
}
