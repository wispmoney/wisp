import {Locator, Page, expect} from '@playwright/test';

export class HomePage {
  readonly page: Page;
  /** The signed-in account's name and email, as Settings' Profile shows them (`openProfile`). */
  readonly accountName: Locator;
  readonly accountEmail: Locator;
  /** The desktop sidebar, which the app shows only once it has the signed-in account. */
  readonly sidebar: Locator;
  readonly settingsLink: Locator;
  readonly logOutButton: Locator;
  readonly welcomeToastTitle: Locator;
  readonly welcomeToastDescription: Locator;
  readonly alreadyVerifiedToastTitle: Locator;
  readonly emptyStateTitle: Locator;
  readonly chooseBankButton: Locator;
  /** Home's headline: what was spent this month, the line of its days, and the balance. */
  readonly monthBand: Locator;
  readonly pace: Locator;
  readonly paceFigure: Locator;
  readonly paceNote: Locator;
  readonly paceLine: Locator;
  readonly balance: Locator;
  readonly balanceFigure: Locator;
  readonly balanceNote: Locator;
  readonly yearTable: Locator;
  readonly title: Locator;

  constructor(page: Page) {
    this.page = page;
    this.accountName = page.getByTestId('current-account-name');
    this.accountEmail = page.getByTestId('current-account-email');
    this.sidebar = page.getByTestId('app-sidebar');
    this.settingsLink = page.getByRole('link', {name: 'Settings', exact: true});
    this.logOutButton = page.getByTestId('log-out-button');
    this.welcomeToastTitle = page.getByText('Welcome to Wisp!');
    this.welcomeToastDescription = page.getByText('Your email has been verified.');
    this.alreadyVerifiedToastTitle = page.getByText('Your email has already been verified.');
    this.emptyStateTitle = page.getByRole('heading', {
      name: 'See where your money goes, from one bank statement',
    });
    this.chooseBankButton = page.getByRole('main').getByRole('button', {name: 'Choose your bank'});
    this.monthBand = this.section('This month');
    this.pace = this.monthBand.getByTestId('pace');
    this.paceFigure = this.monthBand.getByTestId('pace-figure');
    this.paceNote = this.monthBand.getByTestId('pace-note');
    this.paceLine = this.monthBand.getByRole('slider');
    this.balance = this.monthBand.getByTestId('balance');
    this.balanceFigure = this.monthBand.getByTestId('balance-figure');
    this.balanceNote = this.monthBand.getByTestId('balance-note');
    this.yearTable = page.getByRole('region', {name: 'Year by year'});
    this.title = page
      .getByRole('main')
      .getByRole('heading', {level: 1, name: /^(Home|Good (morning|afternoon|evening), .+)$/});
  }

  /** One of Home's sections by its heading. */
  section(name: string) {
    return this.page.getByRole('main').getByRole('region', {name, exact: true});
  }

  /**
   * Waits for Home's own title, not only its URL. The previous page stays on screen while Home's code loads, and leaving
   * before it has loaded makes WebKit abort the import. The router then reloads Home, which cancels the next
   * `page.goto`.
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

  /** Opens Settings' Profile from the shell, without reloading the page. */
  async openProfile() {
    await this.settingsLink.click();
    await expect(this.page).toHaveURL(/\/settings\/profile$/);
  }

  async expectUserLoggedIn() {
    await this.openProfile();
    await expect(this.accountEmail).toBeVisible();
  }

  /** Logs out from Settings, opening it first unless it is already open. */
  async logOut() {
    if (!(await this.page.getByTestId('settings-dialog').isVisible()))
      await this.settingsLink.click();
    await this.logOutButton.click();
  }
}
