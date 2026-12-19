import {BrowserContext, Page} from '@playwright/test';

import {API_URL, expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {LoginPage} from '../../pages/login.page';
import {overSettings, settingsDialog} from '../../utils/settings';

test.describe('Account Settings: Sessions', () => {
  let page2: Page;
  let loginPage2: LoginPage;
  let context2: BrowserContext | undefined;

  test.beforeEach(async ({browser, freshAccount, securitySettingsPage, homePage}) => {
    context2 = await browser.newContext({storageState: {cookies: [], origins: []}});
    page2 = await context2.newPage();
    loginPage2 = new LoginPage(page2);
    const homePage2 = new HomePage(page2);
    await loginPage2.login(freshAccount.email, freshAccount.password);
    await homePage2.expectToBeOnPage();
    await homePage2.openProfile();
    await expect(homePage2.accountEmail).toHaveText(freshAccount.email);

    await securitySettingsPage.navigate();
    await expect(homePage.navigation).toBeVisible();
    await expect(securitySettingsPage.sessionCards).toHaveCount(2);
  });

  test.afterEach(async () => {
    await context2?.close();
    context2 = undefined;
  });

  test('logs another device out after a confirmation over Settings that shows which device it is, ending it on that device', async ({
    page,
    securitySettingsPage,
  }) => {
    const otherSessionCard = securitySettingsPage.otherSessionCards.first();
    await expect(otherSessionCard).toContainText(/ on .*Active /);
    await otherSessionCard.getByRole('button', {name: /^Log out .+ on .+/}).click();
    const confirmation = overSettings(page);
    await expect(confirmation.getByRole('heading')).toHaveText(/^Log out .+ on .+\?$/);
    await expect(confirmation.getByText(/^Active /)).toBeVisible();
    await expect(confirmation.getByText('IP address', {exact: true})).toBeVisible();
    await confirmation.getByTestId('revoke-session-button').click();

    await expect(confirmation).toBeHidden();
    await expect(settingsDialog(page)).toBeVisible();
    await expect(securitySettingsPage.sessionRevokeSuccessToast).toBeVisible();
    await expect(otherSessionCard).not.toBeVisible();

    await page2.reload();
    await loginPage2.expectToBeOnPage();
  });

  test('lists this device first and logs out every other device after a confirmation', async ({
    securitySettingsPage,
    page: page1,
  }) => {
    const devices = page1.getByRole('region', {name: 'Logged-in devices'});
    await expect(devices.getByRole('listitem')).toHaveCount(2);
    await expect(securitySettingsPage.sessionCards.first()).toHaveAttribute(
      'data-current-session',
      'true',
    );
    await expect(securitySettingsPage.sessionCards.first()).toContainText('This device');

    // The confirmation opens over Settings; Escape closes only the confirmation.
    const confirmation = overSettings(page1);
    await securitySettingsPage.revokeAllButton.click();
    await expect(confirmation.getByText('Log out every device except this one?')).toBeVisible();
    await page1.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(settingsDialog(page1)).toBeVisible();
    await expect(securitySettingsPage.revokeAllButton).toBeFocused();
    await expect(securitySettingsPage.sessionCards).toHaveCount(2);

    await securitySettingsPage.revokeAllButton.click();
    await securitySettingsPage.revokeAllButtonConfirm.click();

    await expect(page1.getByText('Other devices logged out.', {exact: true})).toBeVisible();
    await expect(securitySettingsPage.currentSessionCard).toBeVisible();
    await expect(securitySettingsPage.sessionCards).toHaveCount(1);
    await expect(securitySettingsPage.revokeAllButton).not.toBeVisible();
  });

  test('logs this device out after its confirmation', async ({
    securitySettingsPage,
    loginPage: loginPage1,
  }) => {
    const expectNoSessionWarning = watchSessionWarning(loginPage1.page);
    await securitySettingsPage.logOutThisDevice();

    await loginPage1.expectToBeOnPage();
    await expectNoSessionWarning();
  });

  test('Log out at the foot of Settings returns to login without a session warning', async ({
    homePage,
    loginPage: loginPage1,
  }) => {
    const expectNoSessionWarning = watchSessionWarning(loginPage1.page);
    await homePage.logOut();

    await loginPage1.expectToBeOnPage();
    await expectNoSessionWarning();
  });
});

/**
 * Screens still open while the tab leaves for /login are refused by Wisp; a chosen logout is no expired session.
 * Start watching before logging out: the returned check waits until Wisp requests have been quiet for 500ms.
 */
function watchSessionWarning(page: Page) {
  let inFlight = 0;
  let lastActivity = Date.now();
  const track = (change: number) => (request: {url: () => string}) => {
    if (!request.url().startsWith(API_URL)) return;
    inFlight += change;
    lastActivity = Date.now();
  };
  page.on('request', track(1));
  page.on('requestfinished', track(-1));
  page.on('requestfailed', track(-1));
  return async () => {
    await expect.poll(() => inFlight === 0 && Date.now() - lastActivity >= 500).toBe(true);
    // Read once: a retrying assertion would wait for the toast to time out on its own.
    expect(await page.getByText('Your session has expired').count()).toBe(0);
  };
}
