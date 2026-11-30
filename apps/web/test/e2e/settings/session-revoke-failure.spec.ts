import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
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

test.use({storageState: {cookies: [], origins: []}});

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
  await page.route('**/auth/sessions', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({json: [session('current', true), session('other', false)]})
      : route.fulfill({status: 500, json: {message: 'Synthetic failure'}}),
  );
});

test('a failed session logout is reported in its details, which stay open to try again', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  await page
    .getByTestId('session-card')
    .and(page.locator('[data-current-session="false"]'))
    .click();
  const sheet = page.getByRole('dialog');
  const logOut = sheet.getByTestId('revoke-session-button');
  await logOut.click();
  try {
    await expect(logOut).toHaveText('Logging out…');
    await expect(logOut).toBeDisabled();
  } finally {
    release();
  }
  await expect(sheet.getByRole('alert')).toHaveText(
    'The session could not be logged out. Try again.',
  );
  expect(await countAfterToasts(page, page.getByText(/could not be logged out/))).toBe(1);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(logOut).toHaveText('Log out');
  await expect(logOut).toBeEnabled();
});

test('a session logout that fails after its details closed toasts once', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  await page
    .getByTestId('session-card')
    .and(page.locator('[data-current-session="false"]'))
    .click();
  const sheet = page.getByRole('dialog');
  await sheet.getByTestId('revoke-session-button').click();
  try {
    await page.keyboard.press('Escape');
  } finally {
    // Answered at once, while the details are still animating out.
    release();
  }
  await expect(sheet).toBeHidden();
  const failure = page.getByText('The session could not be logged out. Try again.');
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
});

test('a session logout that fails after leaving Security toasts once', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/appearance');
  await page.getByRole('link', {name: 'Security'}).first().click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await page
    .getByTestId('session-card')
    .and(page.locator('[data-current-session="false"]'))
    .click();
  await page.getByRole('dialog').getByTestId('revoke-session-button').click();
  try {
    // Back leaves Security in the app, taking the open details with it.
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/appearance$/);
  } finally {
    release();
  }
  const failure = page.getByText('The session could not be logged out. Try again.');
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
});

test('details reopened while a session logs out show it running, then its failure', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/auth/sessions/other', async (route) => {
    await held;
    await route.fulfill({status: 500, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/security');
  const otherSession = page
    .getByTestId('session-card')
    .and(page.locator('[data-current-session="false"]'));
  await otherSession.click();
  const sheet = page.getByRole('dialog');
  const logOut = sheet.getByTestId('revoke-session-button');
  await logOut.click();
  try {
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await otherSession.click();
    await expect(logOut).toHaveText('Logging out…');
    await expect(logOut).toBeDisabled();
  } finally {
    release();
  }
  const failure = page.getByText('The session could not be logged out. Try again.');
  await expect(sheet.getByRole('alert')).toHaveText(
    'The session could not be logged out. Try again.',
  );
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(logOut).toBeEnabled();
});

test('a revocation of all other sessions that fails after its confirmation closed toasts once', async ({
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
  const dialog = page.getByRole('dialog');
  await page.getByTestId('revoke-all-sessions-button-confirm').click();
  try {
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator('[data-sonner-toast]')).toHaveText(
    "Couldn't log out the other sessions. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't log out the other sessions/))).toBe(
    1,
  );
});
