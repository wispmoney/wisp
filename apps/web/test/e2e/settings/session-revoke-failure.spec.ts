import type {Page} from '@playwright/test';

import {expect, loginSettings, settingsDialog, sidebar, test} from '../../fixtures';
import {fulfillError, holdRequests, rateLimited} from '../../utils/api-mocks';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const deviceConfirmation = (page: Page) =>
  page.getByRole('alertdialog', {name: `Log out ${OTHER_DEVICE}?`});
const logOutDevice = (page: Page) =>
  deviceConfirmation(page).getByRole('button', {name: 'Log out', exact: true});
const othersConfirmation = (page: Page) =>
  page.getByRole('alertdialog', {name: 'Log out other devices'});

function holdFailure(page: Page, url: string, method: string) {
  return holdRequests(page, url, {
    method,
    then: (route) => fulfillError(route, 500, 'Synthetic failure'),
  });
}

test.beforeEach(async ({playwright, freshAccount}) => {
  await logInOnOtherDevice(playwright, freshAccount);
});

test('a failed device logout is reported in its confirmation, which stays open to try again', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/settings/login');
  await loginSettings(page)
    .otherDevices.getByRole('button', {name: /^Log out /})
    .click();
  const confirmation = deviceConfirmation(page);
  const logOut = logOutDevice(page);
  await logOut.click();
  try {
    await expect(confirmation.getByRole('button', {name: 'Logging out…'})).toBeDisabled();
  } finally {
    release();
  }
  await expect(confirmation.getByRole('alert').filter({hasText: /./})).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the device/))).toBe(1);
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole('button', {name: 'Try again', exact: true})).toBeEnabled();
});

test('a device logout that fails after its confirmation closed toasts once', async ({page}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/settings/login');
  await loginSettings(page)
    .otherDevices.getByRole('button', {name: /^Log out /})
    .click();
  await logOutDevice(page).click();
  try {
    await page.keyboard.press('Escape');
  } finally {
    release();
  }
  await expect(deviceConfirmation(page)).toBeHidden();
  const failure = page.getByText("Couldn't log out the device. Try again.");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
});

test('a device logout that fails after leaving Login and security toasts once', async ({page}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Login and security').click();
  await expect(page).toHaveURL(/\/settings\/login$/);
  await loginSettings(page)
    .otherDevices.getByRole('button', {name: /^Log out /})
    .click();
  await logOutDevice(page).click();
  try {
    await page.goBack();
    await expect(page).toHaveURL(/\/help$/);
    await expect(settingsDialog(page).root).toHaveCount(0);
  } finally {
    release();
  }
  const failure = page.getByText("Couldn't log out the device. Try again.");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
});

test('a confirmation reopened while a device logs out shows it running, then its failure', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/settings/login');
  const otherSession = loginSettings(page).otherDevices.getByRole('button', {name: /^Log out /});
  await otherSession.click();
  const confirmation = deviceConfirmation(page);
  await logOutDevice(page).click();
  const pending = confirmation.getByRole('button', {name: 'Logging out…'});
  try {
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await otherSession.click();
    await expect(pending).toBeDisabled();
  } finally {
    release();
  }
  const failure = page.getByText("Couldn't log out the device. Try again.");
  await expect(confirmation.getByRole('alert').filter({hasText: /./})).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(confirmation.getByRole('button', {name: 'Try again', exact: true})).toBeEnabled();
});

test('logging out all other devices that fails after its confirmation closed toasts once', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions', 'DELETE');
  await page.goto('/settings/login');
  await loginSettings(page).logOutOthers.click();
  const dialog = othersConfirmation(page);
  await loginSettings(page).confirmLogOutOthers.click();
  try {
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(dialog).toBeHidden();
  } finally {
    release();
  }
  await expect(toasts(page)).toHaveText("Couldn't log out the other devices. Try again.");
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the other devices/))).toBe(
    1,
  );
});

test('logging out all other devices that fails after Back closed Settings toasts once', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions', 'DELETE');
  await page.goto('/accounts');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Login and security').click();
  await loginSettings(page).logOutOthers.click();
  await loginSettings(page).confirmLogOutOthers.click();
  try {
    await page.goBack();
    await expect(settingsDialog(page).root).toBeHidden();
  } finally {
    release();
  }
  await expect(toasts(page)).toHaveText("Couldn't log out the other devices. Try again.");
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the other devices/))).toBe(
    1,
  );
});

test('a rate-limited device list says how long to wait, loads on Try again, and keeps the list when a refresh is limited', async ({
  page,
}) => {
  let limited = true;
  await rateLimited(page, '**/auth/sessions', {method: 'GET', when: () => limited});
  await page.goto('/settings/login');

  const sessions = settingsDialog(page).root.getByRole('region', {name: 'Logged-in devices'});
  const failure = sessions.getByRole('alert');
  await expect(failure).toHaveText(
    "Couldn't load devicesToo many requests. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  limited = false;
  await sessions.getByRole('button', {name: 'Try again'}).click();
  await expect(loginSettings(page).devices).toHaveCount(2);

  limited = true;
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(failure).toHaveText(
    "Couldn't refresh devices. Too many requests. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  await expect(loginSettings(page).devices).toHaveCount(2);
});

test('offline, the devices stay listed, and logging one out and changing the password are off and say why', async ({
  page,
  context,
}) => {
  await page.goto('/settings/login');
  const security = loginSettings(page);
  await expect(security.devices).toHaveCount(2);
  await context.setOffline(true);
  await security.otherDevices.getByRole('button', {name: /^Log out /}).click();
  await expect(
    deviceConfirmation(page).getByRole('button', {name: 'Offline · Connect to log out'}),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(deviceConfirmation(page)).toBeHidden();
  await expect(security.devices).toHaveCount(2);
  await security.changePassword.click();
  await expect(
    security.passwordForm.getByRole('button', {name: 'Offline · Connect to save'}),
  ).toBeDisabled();

  await context.setOffline(false);
  await expect(security.confirmPassword).toBeEnabled();
});

test('a device logout that loses the connection says why it is off, then can be tried again', async ({
  page,
  context,
}) => {
  await page.goto('/settings/login');
  const release = await holdRequests(page, '**/auth/sessions/*', {
    method: 'DELETE',
    then: (route) => route.abort('internetdisconnected'),
  });
  await loginSettings(page)
    .otherDevices.getByRole('button', {name: /^Log out /})
    .click();
  await logOutDevice(page).click();
  try {
    await context.setOffline(true);
  } finally {
    release();
  }
  const confirmation = deviceConfirmation(page);
  await expect(
    confirmation.getByRole('button', {name: 'Offline · Connect to log out'}),
  ).toBeDisabled();
  await expect(confirmation.getByRole('alert').filter({hasText: /./})).toBeVisible();
  await context.setOffline(false);
  await expect(confirmation.getByRole('button', {name: 'Try again', exact: true})).toBeEnabled();
});

test('this device can be logged out offline', async ({page, context}) => {
  await page.goto('/settings/login');
  await expect(loginSettings(page).thisDevice).toBeVisible();
  await context.setOffline(true);
  await loginSettings(page).logOutDevice(loginSettings(page).thisDevice);
  await expect(page).toHaveURL(LOGIN_PAGE);
});
