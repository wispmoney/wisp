import type {CreatedPersonalAccessToken} from '@wisp/contracts';

import {API_URL, expect, test} from '../../fixtures';
import {overSettings, settingsDialog} from '../../utils/settings';

// This journey uses the paired API implementation, not browser-intercepted token responses.
test.use({storageState: {cookies: [], origins: []}});

test('a signed-in account creates a one-time token and revokes its read-only access', async ({
  page,
  freshAccount,
  browserName,
}) => {
  // Only Chromium lets a test read the clipboard back; WebKit still runs the copy itself.
  const canReadClipboard = browserName === 'chromium';
  if (canReadClipboard)
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/settings/integrations');
  await expect(page.getByTestId('app-sidebar')).toBeVisible();
  const settings = settingsDialog(page);
  await expect(settings.getByText('No access tokens yet.')).toBeVisible();
  await settings.getByRole('button', {name: 'New token', exact: true}).click();
  const dialog = settings.getByRole('region', {name: 'New access token'});
  await dialog.getByLabel('Name', {exact: true}).fill('Example API integration');
  await dialog.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  const createdResponse = page.waitForResponse(
    (response) =>
      response.url() === `${API_URL}/personal-access-tokens` &&
      response.request().method() === 'POST',
  );
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  const created = await createdResponse;
  expect(created.status()).toBe(201);
  const metadata = (await created.json()) as CreatedPersonalAccessToken;
  const secret = metadata.token;
  expect(secret).toBeTruthy();
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(secret);
  await dialog.getByRole('button', {name: 'Copy token', exact: true}).click();
  await expect(dialog.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
  if (canReadClipboard) {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(secret);
  }
  const bearerHeaders = {Authorization: `Bearer ${secret}`};
  expect(
    (await page.request.get(`${API_URL}/bank-connections`, {headers: bearerHeaders})).status(),
  ).toBe(200);
  await dialog.getByRole('button', {name: 'Done', exact: true}).click();
  await expect(dialog).toBeHidden();
  const row = page.getByTestId('access-token-row');
  await expect(row).toContainText('Example API integration');
  const revoke = row.getByRole('button', {name: 'Revoke Example API integration'});
  await revoke.click();
  const confirmation = overSettings(page);
  await expect(confirmation).toContainText(metadata.prefix);
  await expect(confirmation).not.toContainText(secret);
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(page.locator('body')).not.toContainText(secret);
  await page.reload();
  await expect(row).toContainText('Example API integration');
  await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(secret);
  expect(
    JSON.stringify(await page.evaluate(() => ({...localStorage, ...sessionStorage}))),
  ).not.toContain(secret);
  const listed = await page.request.get(`${API_URL}/personal-access-tokens`);
  expect(listed.status()).toBe(200);
  expect(await listed.json()).toEqual([
    expect.objectContaining({id: metadata.id, scopes: ['read']}),
  ]);
  expect(await listed.text()).not.toContain(secret);
  await revoke.click();
  const revokedResponse = page.waitForResponse(
    (response) =>
      response.url() === `${API_URL}/personal-access-tokens/${metadata.id}` &&
      response.request().method() === 'DELETE',
  );
  await confirmation.getByRole('button', {name: 'Revoke token', exact: true}).click();
  expect((await revokedResponse).status()).toBe(204);
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(settings.getByText('No access tokens yet.')).toBeVisible();
  expect(await (await page.request.get(`${API_URL}/personal-access-tokens`)).json()).toEqual([]);
  expect(
    (await page.request.get(`${API_URL}/bank-connections`, {headers: bearerHeaders})).status(),
  ).toBe(401);
});
