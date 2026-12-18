import {BrowserContext, Page} from '@playwright/test';

import {
  API_URL,
  expect,
  home,
  loginForm,
  profileSettings,
  securitySettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {overSettings} from '../../utils/settings';

test.describe('Account Settings: Sessions', () => {
  let page2: Page;
  let context2: BrowserContext | undefined;

  test.beforeEach(async ({browser, page, freshAccount}) => {
    context2 = await browser.newContext({storageState: {cookies: [], origins: []}});
    page2 = await context2.newPage();
    await loginForm(page2).logIn(freshAccount.email, freshAccount.password);
    await home(page2).arrived();
    await sidebar(page2).settings.click();
    await expect(page2).toHaveURL(/\/settings\/profile$/);
    await expect(profileSettings(page2).email).toContainText(freshAccount.email);

    await page.goto('/settings/security');
    await expect(sidebar(page).navigation).toBeVisible();
    await expect(securitySettings(page).devices).toHaveCount(2);
  });

  test.afterEach(async () => {
    await context2?.close();
    context2 = undefined;
  });

  test('logs another device out after a confirmation over Settings that shows which device it is, ending it on that device', async ({
    page,
  }) => {
    const otherSessionCard = securitySettings(page).otherDevices.first();
    await expect(otherSessionCard).toContainText(/ on .*Active /);
    await otherSessionCard.getByRole('button', {name: /^Log out .+ on .+/}).click();
    const confirmation = overSettings(page);
    await expect(confirmation.getByRole('heading')).toHaveText(/^Log out .+ on .+\?$/);
    await expect(confirmation.getByText(/^Active /)).toBeVisible();
    await expect(confirmation.getByText('IP address', {exact: true})).toBeVisible();
    await confirmation.getByRole('button', {name: 'Log out', exact: true}).click();

    await expect(confirmation).toBeHidden();
    await expect(settingsDialog(page).root).toBeVisible();
    await expect(page.getByText('Device logged out.')).toBeVisible();
    await expect(otherSessionCard).not.toBeVisible();

    await page2.reload();
    await expect(page2).toHaveURL('/login');
    await expect(loginForm(page2).email).toBeVisible();
  });

  test('lists this device first and logs out every other device after a confirmation', async ({
    page: page1,
  }) => {
    const security = securitySettings(page1);
    await expect(security.devices).toHaveCount(2);
    await expect(security.devices.first()).toContainText('This device');

    const confirmation = overSettings(page1);
    await security.logOutOthers.click();
    await expect(confirmation.getByText('Log out every device except this one?')).toBeVisible();
    await page1.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(settingsDialog(page1).root).toBeVisible();
    await expect(security.logOutOthers).toBeFocused();
    await expect(security.devices).toHaveCount(2);

    await security.logOutOthers.click();
    await security.confirmLogOutOthers.click();

    await expect(page1.getByText('Other devices logged out.', {exact: true})).toBeVisible();
    await expect(security.thisDevice).toBeVisible();
    await expect(security.devices).toHaveCount(1);
    await expect(security.logOutOthers).toBeHidden();
  });

  test('logs this device out after its confirmation', async ({page}) => {
    const expectNoSessionWarning = watchSessionWarning(page);
    await securitySettings(page).logOutDevice(securitySettings(page).thisDevice);

    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expectNoSessionWarning();
  });

  test('Log out at the foot of Settings returns to login without a session warning', async ({
    page,
  }) => {
    const expectNoSessionWarning = watchSessionWarning(page);
    await settingsDialog(page).logOut();

    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expectNoSessionWarning();
  });
});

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
    expect(await page.getByText('Your session has expired').count()).toBe(0);
  };
}
