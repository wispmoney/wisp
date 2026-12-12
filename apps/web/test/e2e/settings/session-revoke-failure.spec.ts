import type {Page} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {overSettings, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const account = createAccount({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Alex Example',
  email: 'alex@example.com',
});

const session = (id: string, isCurrent: boolean) => ({
  id,
  name: isCurrent ? 'Safari on a phone' : 'Firefox on a laptop',
  ip: '192.0.2.1',
  location: 'Example City',
  deviceType: isCurrent ? 'mobile' : 'desktop',
  browserType: isCurrent ? 'Safari' : 'Firefox',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  isCurrent,
});

/** The other device's Log out, which opens its confirmation over Settings. */
const logOutOther = (page: Page) =>
  page
    .getByTestId('session-card')
    .and(page.locator('[data-current-session="false"]'))
    .getByRole('button', {name: 'Log out Firefox on a laptop', exact: true});

test.use({storageState: {cookies: [], origins: []}});

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
  await page.route('**/auth/sessions', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({json: [session('current', true), session('other', false)]})
      : route.fulfill({status: 500, json: {message: 'Synthetic failure'}}),
  );
});

test('a failed device logout is reported in its confirmation, which stays open to try again', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  await logOutOther(page).click();
  const confirmation = overSettings(page);
  const logOut = confirmation.getByTestId('revoke-session-button');
  await logOut.click();
  try {
    await expect(logOut).toHaveText('Logging out…');
    await expect(logOut).toBeDisabled();
  } finally {
    release();
  }
  await expect(confirmation.getByRole('alert')).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the device/))).toBe(1);
  await expect(confirmation).toBeVisible();
  await expect(logOut).toHaveText('Log out');
  await expect(logOut).toBeEnabled();
});

test('a device logout that fails after its confirmation closed toasts once', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  await logOutOther(page).click();
  const confirmation = overSettings(page);
  await confirmation.getByTestId('revoke-session-button').click();
  try {
    await page.keyboard.press('Escape');
  } finally {
    // Answered at once, while the confirmation is still animating out.
    release();
  }
  await expect(confirmation).toBeHidden();
  const failure = page.getByText("Couldn't log out the device. Try again.");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
});

test('a device logout that fails after leaving Security toasts once', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/help');
  await page.getByRole('link', {name: 'Settings', exact: true}).click();
  await settingsDialog(page).getByRole('link', {name: 'Security'}).click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await logOutOther(page).click();
  await overSettings(page).getByTestId('revoke-session-button').click();
  try {
    await page.goBack();
    await expect(page).toHaveURL(/\/help$/);
    await expect(settingsDialog(page)).toHaveCount(0);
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
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  const otherSession = logOutOther(page);
  await otherSession.click();
  const confirmation = overSettings(page);
  const logOut = confirmation.getByTestId('revoke-session-button');
  await logOut.click();
  try {
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await otherSession.click();
    await expect(logOut).toHaveText('Logging out…');
    await expect(logOut).toBeDisabled();
  } finally {
    release();
  }
  const failure = page.getByText("Couldn't log out the device. Try again.");
  await expect(confirmation.getByRole('alert')).toHaveText(
    "Couldn't log out the device. Try again.",
  );
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(logOut).toBeEnabled();
});

test('logging out all other devices that fails after its confirmation closed toasts once', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await held;
    await route.fallback();
  });
  await page.goto('/settings/security');
  await page.getByTestId('revoke-all-sessions-button').click();
  const dialog = overSettings(page);
  await page.getByTestId('revoke-all-sessions-button-confirm').click();
  try {
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator('[data-sonner-toast]')).toHaveText(
    "Couldn't log out the other devices. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the other devices/))).toBe(
    1,
  );
});

test('logging out all other devices that fails after Back closed Settings toasts once', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await held;
    await route.fallback();
  });
  await page.goto('/accounts');
  await page.getByTestId('app-sidebar').getByRole('link', {name: 'Settings'}).click();
  const settings = settingsDialog(page);
  await settings.getByRole('link', {name: /^Security/}).click();
  await page.getByTestId('revoke-all-sessions-button').click();
  await page.getByTestId('revoke-all-sessions-button-confirm').click();
  try {
    await page.goBack();
    await expect(settings).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator('[data-sonner-toast]')).toHaveText(
    "Couldn't log out the other devices. Try again.",
  );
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
      ? route.fulfill({status: 429, json: {retryAfterSeconds: 30}})
      : route.fallback(),
  );
  await page.goto('/settings/security');

  const sessions = page.getByRole('region', {name: 'Logged-in devices'});
  const failure = sessions.getByRole('alert');
  await expect(failure.getByRole('heading')).toHaveText("Couldn't load devices");
  await expect(failure).toContainText('Too many requests for now. Try again in about 30 seconds.');
  await expect(failure).toContainText(/429 · \d{2}:\d{2}/);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  limited = false;
  await failure.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByTestId('session-card')).toHaveCount(2);

  limited = true;
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(sessions.getByRole('status')).toContainText(
    "Couldn't refresh devicesShowing the last loaded list. Too many requests for now. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  await expect(page.getByTestId('session-card')).toHaveCount(2);
});
