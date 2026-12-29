import type {Page} from '@playwright/test';
import type {CreatedPersonalAccessToken, PersonalAccessTokenCreateRequest} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, settingsDialog, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {recordCopies} from '../../utils/clipboard';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

test('a signed-in account creates a one-time token with read-only access that is shown only once', async ({
  page,
  freshAccount,
}) => {
  const copies = await recordCopies(page);
  await page.goto('/settings/integrations');
  const settings = settingsDialog(page).root;
  await expect(settings).toBeVisible();
  const tokens = settings.getByRole('region', {name: 'Access tokens', exact: true});
  await expect(settings.getByText('No access tokens yet.')).toBeVisible();
  await settings.getByRole('button', {name: 'New token', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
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
  expect(await copies()).toEqual([secret]);
  expect(
    (
      await page.request.get(`${API_URL}/bank-connections`, {
        headers: {Authorization: `Bearer ${secret}`},
      })
    ).status(),
  ).toBe(200);
  await dialog.getByRole('button', {name: 'Done', exact: true}).click();
  await expect(dialog).toBeHidden();
  const row = tokens.getByRole('listitem');
  await expect(row).toContainText('Example API integration');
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
});

async function createToken(page: Page, password: string, name = 'Example API integration') {
  const created = await page.request.post(`${API_URL}/personal-access-tokens`, {
    data: {name, password} satisfies PersonalAccessTokenCreateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(created.status()).toBe(201);
  return (await created.json()) as CreatedPersonalAccessToken;
}

async function openRevocation(page: Page, password: string) {
  const metadata = await createToken(page, password);
  const bearerHeaders = {Authorization: `Bearer ${metadata.token}`};
  expect(
    (await page.request.get(`${API_URL}/bank-connections`, {headers: bearerHeaders})).status(),
  ).toBe(200);
  await page.goto('/settings/integrations');
  const settings = settingsDialog(page).root;
  const row = settings
    .getByRole('region', {name: 'Access tokens', exact: true})
    .getByRole('listitem');
  await row.getByRole('button', {name: 'Delete Example API integration'}).click();
  const confirmation = page.getByRole('alertdialog', {name: 'Delete Example API integration?'});
  return {metadata, bearerHeaders, settings, row, confirmation};
}

test('revoking a token asks first, and Escape keeps the token', async ({page, freshAccount}) => {
  const {metadata, bearerHeaders, settings, row, confirmation} = await openRevocation(
    page,
    freshAccount.password,
  );
  await expect(confirmation).toContainText(metadata.prefix);
  await expect(confirmation).not.toContainText(metadata.token);
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(row).toContainText('Example API integration');
  await expect(page.locator('body')).not.toContainText(metadata.token);
  expect(
    (await page.request.get(`${API_URL}/bank-connections`, {headers: bearerHeaders})).status(),
  ).toBe(200);
});

test("a confirmed revocation ends the token's access", async ({page, freshAccount}) => {
  const {metadata, bearerHeaders, settings, row, confirmation} = await openRevocation(
    page,
    freshAccount.password,
  );
  const deletions: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') deletions.push(request.url());
  });
  const revokedResponse = page.waitForResponse(
    (response) =>
      response.url() === `${API_URL}/personal-access-tokens/${metadata.id}` &&
      response.request().method() === 'DELETE',
  );
  await confirmation.getByRole('button', {name: 'Delete token', exact: true}).click();
  expect((await revokedResponse).status()).toBe(204);
  await expect(row).toHaveCount(0);
  for (const width of [1280, 320]) {
    await page.setViewportSize({width, height: 900});
    await expect(settings.getByText('No access tokens yet.')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.reload();
  await expect(settings.getByText('No access tokens yet.')).toBeVisible();
  expect(deletions).toHaveLength(1);
  expect(await (await page.request.get(`${API_URL}/personal-access-tokens`)).json()).toEqual([]);
  expect(
    (await page.request.get(`${API_URL}/bank-connections`, {headers: bearerHeaders})).status(),
  ).toBe(401);
});

test('a token already revoked on another device leaves the list at once, and its confirmation closes', async ({
  page,
  freshAccount,
}) => {
  const {metadata, settings, row, confirmation} = await openRevocation(page, freshAccount.password);
  const gone = await page.request.delete(`${API_URL}/personal-access-tokens/${metadata.id}`, {
    headers: APP_ORIGIN_HEADERS,
  });
  expect(gone.status()).toBe(204);
  const release = await holdRequests(page, `${API_URL}/personal-access-tokens`);
  try {
    await confirmation.getByRole('button', {name: 'Delete token', exact: true}).click();
    await expect(confirmation).toBeHidden();
    await expect(row).toHaveCount(0);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  } finally {
    release();
  }
  await expect(settings.getByText('No access tokens yet.')).toBeVisible();
});

test('while the tokens load again, Connect an AI tool is grey until its place is known', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/integrations');
  const connect = page.getByRole('button', {name: 'Connect an AI tool', exact: true});
  await expect(connect).toBeVisible();
  const release = await holdRequests(page, `${API_URL}/personal-access-tokens`);
  try {
    await page.reload();
    await expect(page.getByText('Loading access tokens')).toBeAttached();
    await expect(connect).toHaveCount(0);
  } finally {
    release();
  }
  await expect(connect).toBeVisible();
});

for (const width of [320, 1440])
  for (const {count, what, arrange} of [
    {count: 0, what: 'no tokens', arrange: async () => {}},
    {count: 1, what: 'a token', arrange: createToken},
  ])
    test(`at ${width}px with ${what}, Connect an AI tool stays in place while the tokens cannot be loaded and once they are in`, async ({
      page,
      freshAccount,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 844});
      await arrange(page, freshAccount.password);
      await page.goto('/settings/integrations');
      const connect = page.getByRole('button', {name: 'Connect an AI tool', exact: true});
      const tokens = page.getByRole('region', {name: 'Access tokens', exact: true});
      await expect(tokens.getByRole('listitem')).toHaveCount(count);
      await expect(connect).toBeVisible();
      const place = await boxOf(connect);

      let answer: 'an error' | 'too many requests' | 'the tokens' = 'an error';
      const read = `${API_URL}/personal-access-tokens`;
      await errorReply(page, read, {when: () => answer === 'an error'});
      await rateLimited(page, read, {
        body: {
          statusCode: 429,
          message: 'Too many requests',
          retryAfterSeconds: 59 * 60,
        },
        when: () => answer === 'too many requests',
      });
      await page.reload();
      await expect(tokens.getByRole('alert')).toContainText("Couldn't load access tokens", {
        timeout: 15_000,
      });
      expect(await boxOf(connect), 'failed').toEqual(place);

      answer = 'too many requests';
      await tokens.getByRole('button', {name: 'Try again'}).click();
      await expect(tokens.getByRole('alert')).toHaveText(
        "Couldn't load access tokens. Too many requests. Try again in about 59 minutes.",
        {timeout: 15_000},
      );
      expect(await boxOf(connect), 'too many requests').toEqual(place);

      answer = 'the tokens';
      await tokens.getByRole('button', {name: 'Try again'}).click();
      await expect(tokens.getByRole('alert')).toHaveCount(0);
      expect(await boxOf(connect), 'loaded').toEqual(place);
    });

test.describe('on a phone 320 px wide', () => {
  test.use({viewport: {width: 320, height: 700}, hasTouch: true});

  test('a failed refresh is said below Connect an AI tool, which stays in place under tokens with long names', async ({
    page,
    freshAccount,
  }) => {
    for (const which of ['first', 'second'])
      await createToken(
        page,
        freshAccount.password,
        `Example integration for the ${which} spreadsheet with a long name`,
      );
    let isRefused = false;
    await rateLimited(page, `${API_URL}/personal-access-tokens`, {
      body: {statusCode: 429, message: 'Too many requests', retryAfterSeconds: 59 * 60},
      when: () => isRefused,
    });
    await page.goto('/settings/integrations');
    const {root} = settingsDialog(page);
    const tokens = root.getByRole('listitem');
    const connect = root.getByRole('button', {name: 'Connect an AI tool', exact: true});
    await expect(tokens).toHaveCount(2);
    await expect(connect).toBeVisible();
    const place = await boxOf(connect);

    isRefused = true;
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const failed = root.getByRole('alert');
    await expect(failed).toHaveText(
      "Couldn't refresh access tokens. Too many requests. Try again in about 59 minutes.",
      {timeout: 15_000},
    );
    await expect(tokens).toHaveCount(2);
    expect(await boxOf(connect), 'refresh failed').toEqual(place);
    expect((await boxOf(failed)).y).toBeGreaterThan(place.y + place.height);

    isRefused = false;
    await root.getByRole('button', {name: 'Try again'}).click();
    await expect(failed).toHaveCount(0);
    expect(await boxOf(connect), 'refreshed').toEqual(place);
  });

  test('a refused revocation is said in its confirmation without moving a button, and a tap on Try again revokes the token', async ({
    page,
    freshAccount,
  }) => {
    let isRefused = true;
    await rateLimited(page, `${API_URL}/personal-access-tokens/*`, {
      body: {statusCode: 429, message: 'Too many requests'},
      method: 'DELETE',
      when: () => isRefused,
    });
    const {settings, confirmation} = await openRevocation(page, freshAccount.password);
    await animationsSettled(confirmation);
    const cancel = confirmation.getByRole('button', {name: 'Cancel', exact: true});
    const before = await boxOf(cancel);

    await confirmation.getByRole('button', {name: 'Delete token', exact: true}).tap();
    await expect(confirmation.getByRole('alert')).toHaveText(
      'Too many requests. Try again in a moment.',
    );
    expect(await boxOf(cancel)).toEqual(before);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    isRefused = false;
    await confirmation.getByRole('button', {name: 'Try again', exact: true}).tap();
    await expect(confirmation).toBeHidden();
    await expect(settings.getByText('No access tokens yet.')).toBeVisible();
    await expect(settings.getByRole('button', {name: 'New token', exact: true})).toBeFocused();
  });
});
