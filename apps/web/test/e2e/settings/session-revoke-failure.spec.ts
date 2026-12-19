import type {Page} from '@playwright/test';

import {expect, securitySettings, settingsDialog, sidebar, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {countAfterToasts, toasts} from '../../utils/toasts';

const deviceConfirmation = (page: Page) =>
  page.getByRole('dialog', {name: `Log out ${OTHER_DEVICE}?`});
const logOutDevice = (page: Page) =>
  deviceConfirmation(page).getByRole('button', {name: 'Log out', exact: true});
const othersConfirmation = (page: Page) =>
  page.getByRole('dialog', {name: 'Log out other devices'});

async function holdFailure(page: Page, url: string, method: string) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await held;
    await fulfillJson(route, {message: 'Synthetic failure'}, 500);
  });
  return release;
}

test.beforeEach(async ({playwright, freshAccount}) => {
  await logInOnOtherDevice(playwright, freshAccount);
});

test('a failed device logout is reported in its confirmation, which stays open to try again', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/settings/security');
  await securitySettings(page)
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
  await expect(confirmation.getByRole('alert')).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the device/))).toBe(1);
  await expect(confirmation).toBeVisible();
  await expect(logOut).toBeEnabled();
});

test('a device logout that fails after its confirmation closed toasts once', async ({page}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/settings/security');
  await securitySettings(page)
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

test('a device logout that fails after leaving Security toasts once', async ({page}) => {
  const release = await holdFailure(page, '**/auth/sessions/*', 'DELETE');
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Security').click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await securitySettings(page)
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
  await page.goto('/settings/security');
  const otherSession = securitySettings(page).otherDevices.getByRole('button', {name: /^Log out /});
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
  await expect(confirmation.getByRole('alert')).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(logOutDevice(page)).toBeEnabled();
});

test('logging out all other devices that fails after its confirmation closed toasts once', async ({
  page,
}) => {
  const release = await holdFailure(page, '**/auth/sessions', 'DELETE');
  await page.goto('/settings/security');
  await securitySettings(page).logOutOthers.click();
  const dialog = othersConfirmation(page);
  await securitySettings(page).confirmLogOutOthers.click();
  try {
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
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
  await settingsDialog(page).section('Security').click();
  await securitySettings(page).logOutOthers.click();
  await securitySettings(page).confirmLogOutOthers.click();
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
  await page.route('**/auth/sessions', (route) =>
    limited && route.request().method() === 'GET'
      ? fulfillJson(route, {retryAfterSeconds: 30}, 429)
      : route.fallback(),
  );
  await page.goto('/settings/security');

  const sessions = settingsDialog(page).root.getByRole('region', {name: 'Logged-in devices'});
  const failure = sessions.getByRole('alert');
  await expect(failure.getByRole('heading')).toHaveText("Couldn't load devices");
  await expect(failure).toContainText('Too many requests for now. Try again in about 30 seconds.');
  await expect(failure).toContainText(/429 · \d{2}:\d{2}/);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  limited = false;
  await failure.getByRole('button', {name: 'Try again'}).click();
  await expect(securitySettings(page).devices).toHaveCount(2);

  limited = true;
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(sessions.getByRole('status')).toContainText(
    "Couldn't refresh devicesShowing the last loaded list. Too many requests for now. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  await expect(securitySettings(page).devices).toHaveCount(2);
});
