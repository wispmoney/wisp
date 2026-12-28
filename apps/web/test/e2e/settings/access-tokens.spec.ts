import type {Locator, Page} from '@playwright/test';
import type {
  CreatedPersonalAccessToken,
  ErrorResponse,
  PersonalAccessToken,
  PersonalAccessTokenCreateRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, settingsDialog, test} from '../../fixtures';
import {
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {recordCopies} from '../../utils/clipboard';
import {pauseInstalledClock} from '../../utils/clock';
import {createHookHarness} from '../../utils/hook-harness';
import {
  animationsSettled,
  atTextSize,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
} from '../../utils/layout';
import {expectAskedAgain, tokenRequests} from '../../utils/settings';
import {countAfterToasts, toasts} from '../../utils/toasts';

const tokenMetadata: PersonalAccessToken = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Example integration',
  prefix: 'wisp_pat_example',
  scopes: ['read'],
  createdAt: '2026-01-02T12:00:00.000Z',
  lastUsedAt: null,
  expiresAt: '2027-01-02T12:00:00.000Z',
};
const secret = 'wisp_pat_example_synthetic_secret_not_a_real_token';

const tokensSection = (page: Page) =>
  page.getByRole('region', {name: 'Access tokens', exact: true});
// Radix: a dialog over Settings hides these rows from assistive tech.
const tokenRows = (page: Page) =>
  page
    .getByRole('region', {name: 'Access tokens', exact: true, includeHidden: true})
    .getByRole('listitem', {includeHidden: true});
const revokeDialog = (page: Page) => page.getByRole('dialog', {name: /^Revoke .*\?$/});

function shownDay(value: string) {
  const [day, month] = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short'})
    .format(new Date(value))
    .split(' ');
  return `${day} ${month}(?: \\d{4})?`;
}

async function createToken(page: Page, name: string, password: string) {
  const response = await page.request.post(`${API_URL}/personal-access-tokens`, {
    data: {name, password} satisfies PersonalAccessTokenCreateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as CreatedPersonalAccessToken;
}

const lifetimesOf = (page: Page) =>
  page
    .getByRole('menuitemradio')
    .or(page.getByRole('dialog', {name: 'Expiration'}).locator('[aria-pressed]'));

async function createInDialog(page: Page, password: string) {
  await page.goto('/settings/integrations');
  const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
  await tokensSection(page).getByRole('button', {name: 'New token', exact: true}).click();
  await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
  await dialog.getByLabel('Current password', {exact: true}).fill(password);
  await dialog.getByRole('button', {name: /^Expiration/}).click();
  await lifetimesOf(page).filter({hasText: '1 year'}).click();
  const createdResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/personal-access-tokens'),
  );
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  return {dialog, created: (await (await createdResponse).json()) as CreatedPersonalAccessToken};
}

const cutOff = (dialog: Locator) =>
  dialog.evaluate((element) => {
    const {paddingLeft, paddingRight} = getComputedStyle(element);
    const {left, right} = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>('p, label, button')]
      .filter((part) => {
        const box = part.getBoundingClientRect();
        const isOutside =
          box.left < left + parseFloat(paddingLeft) - 1 ||
          box.right > right - parseFloat(paddingRight) + 1;
        return isOutside || part.scrollWidth > part.clientWidth + 1;
      })
      .map((part) => part.textContent);
  });

async function minimumButtonHeight(root: Locator) {
  const heights = await root
    .locator('button:not([aria-label="Close"])')
    .evaluateAll((buttons) => buttons.map((button) => parseFloat(getComputedStyle(button).height)));
  return Math.min(...heights);
}

test('the step with the new token fits its form from 320 to 1000px, also at 150% text', async ({
  page,
  freshAccount,
}) => {
  const {dialog, created} = await createInDialog(page, freshAccount.password);
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(created.token);
  for (const width of [320, 390, 1000]) {
    await page.setViewportSize({width, height: 900});
    for (const text of [100, 150])
      await atTextSize(page, text, async () => {
        await expectLoaded(dialog);
        await animationsSettled(dialog);
        expect(await cutOff(dialog), `${width}px at ${text}%`).toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
  }
});

test('delivers the created secret only to the dialog, keeping query and mutation caches secret-free', async () => {
  const {client, renderHook} = createHookHarness({
    '@/utils/api': {api: {post: () => Promise.resolve({...tokenMetadata, token: secret})}},
  });
  let shown: string | undefined;
  client.setQueryData(['personal-access-tokens'], []);
  try {
    const create = renderHook<{mutateAsync: (dto: {name: string}) => Promise<void>}>(
      'src/features/settings/api/use-personal-access-tokens.ts',
      'useCreatePersonalAccessToken',
      (value: string) => {
        shown = value;
      },
    );
    await create.mutateAsync({name: tokenMetadata.name});
    expect(shown).toBe(secret);
    expect(client.getQueryState(['personal-access-tokens'])?.isInvalidated).toBe(true);
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.state),
      ),
    ).not.toContain(secret);
    expect(
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((mutation) => mutation.state),
      ),
    ).not.toContain(secret);
  } finally {
    client.clear();
  }
});

for (const {device, width, minTouchHeight, drawer} of [
  {
    device: 'a computer',
    width: 1440,
    minTouchHeight: 0,
    drawer: false,
  },
  {
    device: 'a phone',
    width: 320,
    minTouchHeight: 44,
    drawer: true,
  },
] as const) {
  test(`on ${device}, creates a token with a picked expiration, and its dialog shows the secret once`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/integrations');
    const section = tokensSection(page);
    const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
    await expect(section.getByText('No access tokens yet.')).toBeVisible();
    await expect(section).toContainText(
      "Connect an AI tool to ask about your spending. It can read everything in your account, but can't change anything.",
    );
    const createInSection = section.getByRole('button', {name: 'New token', exact: true});
    await createInSection.click();
    expect(await minimumButtonHeight(dialog)).toBeGreaterThanOrEqual(minTouchHeight);
    await dialog.getByLabel('Name', {exact: true}).fill(`  ${tokenMetadata.name}  `);
    await dialog.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const expiration = dialog.getByRole('button', {name: /^Expiration/});
    await expect(expiration).toHaveText('90 days');
    await expiration.click();
    const lifetimes = lifetimesOf(page);
    await expect(lifetimes).toHaveText(['30 days', '90 days', '1 year', 'No expiration']);
    await expect(
      lifetimes.and(page.locator('[aria-checked="true"], [aria-pressed="true"]')),
    ).toHaveText('90 days');
    await expect(lifetimes.nth(1)).toBeFocused();
    await lifetimes.nth(2).click();
    await expect(lifetimes).toHaveCount(0);
    await expect(expiration).toHaveText('1 year');
    await expect(expiration).toBeFocused();
    const creating = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/personal-access-tokens'),
    );
    const createdResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/personal-access-tokens'),
    );
    await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
    expect((await creating).postDataJSON()).toEqual({
      name: tokenMetadata.name,
      expiresInDays: 365,
      password: freshAccount.password,
    } satisfies PersonalAccessTokenCreateRequest);
    const created = (await (await createdResponse).json()) as CreatedPersonalAccessToken;
    const field = dialog.getByLabel('Access token', {exact: true});
    await expect(field).toHaveValue(created.token);
    expect(await minimumButtonHeight(dialog)).toBeGreaterThanOrEqual(minTouchHeight);
    await expect(dialog).toContainText("You won't see it again.");
    await expect(field).toBeFocused();
  });

  test(`on ${device}, a created token's secret is a monospace field with Copy inside it, selected on focus, copied without a focus ring, and stored nowhere`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    const copies = await recordCopies(page);
    const {dialog, created} = await createInDialog(page, freshAccount.password);
    const field = dialog.getByLabel('Access token', {exact: true});
    await expect(field).toHaveValue(created.token);
    const copyButton = dialog.getByRole('button', {name: 'Copy token', exact: true});
    expect(await field.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono/i);
    await animationsSettled(dialog);
    const [fieldBox, copyBox] = await Promise.all([field.boundingBox(), copyButton.boundingBox()]);
    expect(fieldBox!.height).toBeLessThanOrEqual(48);
    expect(copyBox!.x).toBeGreaterThan(fieldBox!.x + fieldBox!.width - 1);
    expect(copyBox!.y).toBeGreaterThanOrEqual(fieldBox!.y - 1);
    expect(copyBox!.y + copyBox!.height).toBeLessThanOrEqual(fieldBox!.y + fieldBox!.height + 1);
    await field.focus();
    expect(
      await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
    ).toEqual([0, created.token.length]);
    const fieldFrame = field.locator('xpath=..');
    const ringless = async () =>
      expect(await fieldFrame.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
    await ringless();
    await page.clock.install();
    await copyButton.click();
    await ringless();
    await expect(dialog.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    expect(await copies()).toEqual([created.token]);
    await page.clock.runFor(2000);
    await expect(dialog.getByRole('button', {name: 'Copy token', exact: true})).toBeVisible({
      timeout: 1000,
    });
    await page.clock.resume();
    const storage = await page.evaluate(() => ({
      local: {...localStorage},
      session: {...sessionStorage},
      url: location.href,
    }));
    expect(JSON.stringify(storage)).not.toContain(created.token);
    await expectNoHorizontalOverflow(page);
  });

  test(`on ${device}, Done lists a created token below New token with when it expires, and New token starts afresh`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    const requests = tokenRequests(page);
    const {dialog, created} = await createInDialog(page, freshAccount.password);
    const createInSection = tokensSection(page).getByRole('button', {
      name: 'New token',
      exact: true,
    });
    await dialog.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(dialog).toBeHidden();
    const row = tokenRows(page);
    const expires = shownDay(created.expiresAt!);
    await expect(row).toHaveText(
      new RegExp(`^Example integration\\s*Never used\\s*·\\s*Expires ${expires}\\s*Revoke$`),
    );
    await expect(row.locator('svg.lucide-key-round')).toBeVisible();
    const usage = row.getByText('Never used', {exact: true});
    await expect(usage).toBeVisible();
    const nameBox = await row.getByText(tokenMetadata.name, {exact: true}).boundingBox();
    const usageBox = await usage.boundingBox();
    expect(usageBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height);
    expect((await createInSection.boundingBox())!.y).toBeLessThan((await row.boundingBox())!.y);
    await expect(createInSection).toBeFocused();
    await createInSection.click();
    await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue('');
    await expect(dialog.getByRole('button', {name: /^Expiration/})).toHaveText('90 days');
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(createInSection).toBeFocused();
    expect(requests.filter((method) => method === 'POST')).toHaveLength(1);
    expect(requests).not.toContain('DELETE');
  });

  test(`on ${device}, once its dialog closes, a created token's secret shows nowhere, not in its revocation or after a reload`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const section = tokensSection(page);
    const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
    const createInSection = section.getByRole('button', {name: 'New token', exact: true});
    await createInSection.click();
    await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
    await dialog.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const createdResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/personal-access-tokens'),
    );
    await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
    const created = (await (await createdResponse).json()) as CreatedPersonalAccessToken;
    await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(created.token);
    await dialog.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(dialog).toBeHidden();
    const row = tokenRows(page);
    await expect(row).toContainText(tokenMetadata.name);
    await expect(page.locator('body')).not.toContainText(created.token);
    const confirmation = revokeDialog(page);
    await row.getByRole('button', {name: `Revoke ${tokenMetadata.name}`}).click();
    await expect(confirmation).toContainText(`Revoke ${tokenMetadata.name}?`);
    await expect(confirmation).not.toContainText(created.token);
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await page.reload();
    await expect(row).toContainText(tokenMetadata.name);
    await expect(page.locator('body')).not.toContainText(created.token);
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    expect(requests.filter((method) => method === 'POST')).toHaveLength(1);
  });

  test(`on ${device}, the revocation dialog shows the token's details, and Escape keeps the token`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    const created = await createToken(page, tokenMetadata.name, freshAccount.password);
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const settings = settingsDialog(page).root;
    const row = tokenRows(page);
    const expires = shownDay(created.expiresAt!);
    const revoke = row.getByRole('button', {name: `Revoke ${tokenMetadata.name}`});
    await revoke.focus();
    await page.keyboard.press('Enter');
    const confirmation = revokeDialog(page);
    await expect(confirmation).toBeVisible();
    await expect(confirmation.and(page.locator('[data-vaul-drawer]'))).toHaveCount(drawer ? 1 : 0);
    await expect
      .poll(async () => {
        const box = await confirmation.boundingBox();
        return box !== null && Math.abs(box.y + box.height - 900) <= 1;
      })
      .toBe(drawer);
    await expect(confirmation).toContainText(`Revoke ${tokenMetadata.name}?`);
    await expect(confirmation.getByRole('term')).toHaveText([
      'Starts with',
      'Created',
      'Last used',
      'Expires',
    ]);
    await expect(confirmation.getByRole('definition')).toHaveText([
      `${created.prefix}…`,
      new RegExp(`^${shownDay(created.createdAt)}, \\d{2}:\\d{2}$`),
      'Never used',
      new RegExp(`^${expires}$`),
    ]);
    await expect(confirmation).not.toContainText(created.token);
    expect(await minimumButtonHeight(confirmation)).toBeGreaterThanOrEqual(minTouchHeight);
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(settings).toBeVisible();
    await expect(revoke).toBeFocused();
    await page.reload();
    await expect(row).toContainText(tokenMetadata.name);
    expect(requests).not.toContain('DELETE');
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, Cancel in the revocation dialog keeps the token`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    await createToken(page, tokenMetadata.name, freshAccount.password);
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const row = tokenRows(page);
    const confirmation = revokeDialog(page);
    await row.getByRole('button', {name: `Revoke ${tokenMetadata.name}`}).click();
    const cancel = confirmation.getByRole('button', {name: 'Cancel', exact: true});
    const answer = confirmation.getByRole('button', {name: 'Revoke token', exact: true});
    const widthOf = (button: Locator) =>
      button.evaluate((element: HTMLElement) => element.offsetWidth);
    expect(await widthOf(answer)).toBe(await widthOf(cancel));
    await cancel.click();
    await expect(confirmation).toBeHidden();
    await page.reload();
    await expect(row).toContainText(tokenMetadata.name);
    expect(requests).not.toContain('DELETE');
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, revokes a token once confirmed`, async ({page, freshAccount}) => {
    await page.setViewportSize({width, height: 900});
    await createToken(page, tokenMetadata.name, freshAccount.password);
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const section = tokensSection(page);
    const row = tokenRows(page);
    const confirmation = revokeDialog(page);
    await row.getByRole('button', {name: `Revoke ${tokenMetadata.name}`}).click();
    await confirmation.getByRole('button', {name: 'Revoke token', exact: true}).click();
    await expect(confirmation).toBeHidden();
    await expect(row).toHaveCount(0);
    await expect(section.getByText('No access tokens yet.')).toBeVisible();
    await page.reload();
    await expect(section.getByText('No access tokens yet.')).toBeVisible();
    expect(requests.filter((method) => method === 'DELETE')).toHaveLength(1);
    expect(requests).not.toContain('POST');
    await expectNoHorizontalOverflow(page);
  });
}

for (const {press, hasTouch, viewport, pressAt} of [
  {
    press: 'tap',
    hasTouch: true,
    viewport: {width: 390, height: 844},
    pressAt: (page: Page, x: number, y: number) => page.touchscreen.tap(x, y),
  },
  {
    press: 'click',
    hasTouch: false,
    viewport: {width: 1280, height: 800},
    pressAt: async (page: Page, x: number, y: number, clickCount: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down({clickCount});
      await page.mouse.up({clickCount});
    },
  },
])
  test.describe(`by ${press}`, () => {
    test.use({hasTouch, viewport});

    test(`a double ${press} on Revoke opens its question and leaves it open, and a later ${press} beside it closes it`, async ({
      page,
      freshAccount,
    }) => {
      await createToken(page, tokenMetadata.name, freshAccount.password);
      await page.clock.install();
      await page.goto('/settings/integrations');
      const revoke = tokenRows(page).getByRole('button', {name: `Revoke ${tokenMetadata.name}`});
      await revoke.click({trial: true});
      const {x, y, width, height} = await boxOf(revoke);
      const pressIt = (clickCount: number) =>
        pressAt(page, x + width / 2, y + height / 2, clickCount);
      const confirmation = revokeDialog(page);
      await pauseInstalledClock(page);
      await pressIt(1);
      await page.clock.runFor(150);
      await expect(confirmation).toHaveAttribute('data-state', 'open');
      await pressIt(2);
      await page.clock.runFor(1_000);
      await expect(confirmation).toHaveAttribute('data-state', 'open');
      await pressIt(1);
      await page.clock.resume();
      await expect(confirmation).toBeHidden();
    });
  });

test('validates names, keeps creation open while pending, and offers manual copy when the clipboard is unavailable', async ({
  page,
  freshAccount,
}) => {
  const release = await holdRequests(page, `${API_URL}/personal-access-tokens`, {method: 'POST'});
  const releaseRefresh = await holdRequests(page, `${API_URL}/personal-access-tokens`, {
    when: (request) => request.method() !== 'POST' && release.held.length > 0,
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () => Promise.reject(new Error('Synthetic clipboard refusal')),
      },
    });
  });
  await page.goto('/settings/integrations');
  const trigger = tokensSection(page).getByRole('button', {name: 'New token', exact: true});
  await trigger.click();
  const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
  const name = dialog.getByLabel('Name', {exact: true});
  const submit = dialog.getByRole('button', {name: 'Create token', exact: true});
  await dialog.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await name.fill('   ');
  await submit.click();
  await expect(dialog.getByText('Enter a token name.', {exact: true})).toBeVisible();
  await name.fill('x'.repeat(101));
  await submit.click();
  await expect(dialog.getByText('Use 100 characters or fewer.', {exact: true})).toBeVisible();
  expect(release.held).toHaveLength(0);
  await name.fill('x'.repeat(100));
  const createdResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/personal-access-tokens'),
  );
  try {
    await submit.click();
    await expect(dialog.getByRole('button', {name: 'Creating…', exact: true})).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', {name: 'Close', exact: true})).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    release();
    const created = (await (await createdResponse).json()) as CreatedPersonalAccessToken;
    await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(created.token);
    await dialog.getByRole('button', {name: 'Copy token', exact: true}).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      "Couldn't copy. Select the token and copy it.",
    );
    expect(await countAfterToasts(page, page.getByText(/Couldn't copy/))).toBe(1);
    await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(created.token);
    await dialog.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(dialog).toBeHidden();
  } finally {
    release();
    releaseRefresh();
  }
  await trigger.click();
  await expect(name).toHaveValue('');
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Close', exact: true}).click();
  expect(release.held).toHaveLength(1);
});

test('a failed creation preserves the name for retry and clears the error when dismissed', async ({
  page,
  freshAccount,
}) => {
  let fail: 'rate-limit' | 'refused' | null = 'rate-limit';
  await rateLimited(page, `${API_URL}/personal-access-tokens`, {
    body: {statusCode: 429, message: 'Synthetic rate limit'},
    method: 'POST',
    when: () => fail === 'rate-limit',
  });
  await errorReply(page, `${API_URL}/personal-access-tokens`, {
    status: 400,
    body: {statusCode: 400, message: 'Synthetic failure'},
    method: 'POST',
    when: () => fail === 'refused',
  });
  await page.goto('/settings/integrations');
  const trigger = page.getByRole('button', {name: 'New token', exact: true});
  await trigger.click();
  const dialog = page.getByRole('dialog', {name: 'New access token', exact: true});
  const password = dialog.getByLabel('Current password', {exact: true});
  await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
  await password.fill('not-the-password');
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(dialog.getByRole('alert')).toHaveText('Too many requests. Try again later.');
  await expect(dialog.getByRole('button', {name: 'Create token', exact: true})).toBeEnabled();
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  fail = null;
  const refusal = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/personal-access-tokens'),
  );
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  expect(((await (await refusal).json()) as ErrorResponse).code).toBe('invalid_password');
  const wrongPassword = 'That password is wrong. Enter your current password.';
  await expectAskedAgain(password, wrongPassword);
  fail = 'refused';
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText("Couldn't create your token");
  expect(await countAfterToasts(page, page.getByText(/Couldn't create your token/))).toBe(1);
  await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue(tokenMetadata.name);
  await dialog.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(dialog.getByRole('alert')).toBeEmpty();
  await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue('');
  fail = null;
  await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
  await password.fill(freshAccount.password);
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(
    /^wisp_pat_[A-Za-z0-9_-]+$/,
  );
});

test.describe('tokens used, expired and expiring at a fixed time', () => {
  const TODAY = '2026-06-15T12:00:00.000Z';

  test('retries a failed list load and retains a token until revocation succeeds', async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(20_000);
    await page.clock.setFixedTime(TODAY);
    let loadFails = true;
    let revokeFails: 'rate-limit' | 'conflict' | null = 'rate-limit';
    const longName = 'W'.repeat(100);
    let tokens: PersonalAccessToken[] = [
      {
        ...tokenMetadata,
        name: longName,
        lastUsedAt: '2026-01-03T12:30:00.000Z',
        expiresAt: '2026-02-01T12:00:00.000Z',
      },
      {
        ...tokenMetadata,
        id: '00000000-0000-4000-8000-000000000003',
        name: 'Example used today',
        lastUsedAt: '2026-06-15T09:00:00.000Z',
        expiresAt: null,
      },
      {
        ...tokenMetadata,
        id: '00000000-0000-4000-8000-000000000004',
        name: 'Example expiring in two weeks',
        lastUsedAt: '2026-06-15T09:00:00.000Z',
        expiresAt: '2026-06-29T09:00:00.000Z',
      },
      {
        ...tokenMetadata,
        id: '00000000-0000-4000-8000-000000000005',
        name: 'Example expiring later',
        lastUsedAt: '2026-06-15T09:00:00.000Z',
        expiresAt: '2026-06-30T09:00:00.000Z',
      },
    ];
    // eslint-disable-next-line wisp-playwright/mock-helper -- tokens used and expiring at times the API's clock can't be set to
    await page.route(`${API_URL}/personal-access-tokens`, (route) =>
      fulfillJson<PersonalAccessToken[]>(route, tokens),
    );
    await rateLimited(page, `${API_URL}/personal-access-tokens`, {
      body: {statusCode: 429, message: 'Synthetic rate limit'},
      when: () => loadFails,
    });
    // eslint-disable-next-line wisp-playwright/mock-helper -- revokes the listed tokens, which the API never created
    await page.route(`${API_URL}/personal-access-tokens/*`, (route) => {
      tokens = tokens.slice(1);
      return route.fulfill({status: 204});
    });
    await rateLimited(page, `${API_URL}/personal-access-tokens/*`, {
      body: {statusCode: 429, message: 'Synthetic rate limit'},
      when: () => revokeFails === 'rate-limit',
    });
    await errorReply(page, `${API_URL}/personal-access-tokens/*`, {
      status: 409,
      body: {statusCode: 409, message: 'Synthetic conflict'},
      when: () => revokeFails === 'conflict',
    });
    await page.setViewportSize({width: 320, height: 900});
    await page.goto('/settings/integrations');
    await expect(page.getByRole('heading', {name: "Couldn't load access tokens"})).toBeVisible();
    loadFails = false;
    await page.getByRole('button', {name: 'Try again', exact: true}).click();
    const rows = tokenRows(page);
    for (const [index, shown, hidden] of [
      [0, 'Expired', ['Last used 3 Jan']],
      [1, 'Last used today', []],
      [2, 'Expires 29 Jun', ['Last used today']],
      [3, 'Last used today', ['Expires 30 Jun']],
    ] as const) {
      await expect(rows.nth(index).getByText(shown, {exact: true})).toBeVisible();
      for (const text of hidden)
        await expect(rows.nth(index).getByText(text, {exact: true})).toBeHidden();
    }
    const dialog = revokeDialog(page);
    await rows
      .nth(1)
      .getByRole('button', {name: /^Revoke /})
      .focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('definition').last()).toHaveText('Never');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await rows
      .nth(0)
      .getByRole('button', {name: /^Revoke /})
      .focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('definition').last()).toHaveText('Expired 1 Feb');
    await expectNoHorizontalOverflow(page);
    await page.setViewportSize({width: 568, height: 320});
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= 320;
      })
      .toBe(true);
    await dialog.hover();
    await page.mouse.wheel(0, 600);
    await expect.poll(() => dialog.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(dialog.getByRole('button', {name: 'Revoke token', exact: true})).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.getByRole('button', {name: 'Cancel', exact: true})).toBeInViewport({
      ratio: 1,
    });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.setViewportSize({width: 320, height: 900});
    const row = rows.filter({hasText: longName});
    await expectNoHorizontalOverflow(page);
    await row.getByRole('button', {name: /^Revoke /}).focus();
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', {name: 'Revoke token', exact: true}).click();
    await expect(toasts(page)).toHaveText(/^Too many requests/);
    expect(await countAfterToasts(page, page.getByText(/^Too many requests/))).toBe(1);
    await expect(dialog.getByRole('button', {name: 'Revoke token', exact: true})).toBeEnabled();
    expect(await countAfterToasts(page, page.getByText(/Couldn't revoke the token/))).toBe(0);
    await toasts(page).getByRole('button', {name: 'Close'}).click();
    revokeFails = 'conflict';
    await dialog.getByRole('button', {name: 'Revoke token', exact: true}).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText("Couldn't revoke the token");
    expect(await countAfterToasts(page, page.getByText(/Couldn't revoke the token/))).toBe(1);
    await expect(row).toHaveCount(1);
    revokeFails = null;
    await dialog.getByRole('button', {name: 'Revoke token', exact: true}).focus();
    await page.keyboard.press('Enter');
    await expect(row).toHaveCount(0);
  });
});

test('reports a revocation that fails after its confirmation was closed', async ({
  page,
  freshAccount,
}) => {
  await createToken(page, tokenMetadata.name, freshAccount.password);
  const release = await holdRequests(page, `${API_URL}/personal-access-tokens/*`, {
    then: (route) => fulfillError(route, 409, 'Synthetic failure'),
  });
  await page.goto('/settings/integrations');
  const row = tokenRows(page);
  await row.getByRole('button', {name: /^Revoke /}).click();
  const dialog = revokeDialog(page);
  await dialog.getByRole('button', {name: 'Revoke token', exact: true}).click();
  try {
    await expect(dialog.getByRole('button', {name: 'Revoking…', exact: true})).toBeDisabled();
    await dialog.getByRole('button', {name: 'Close', exact: true}).first().click();
    await expect(dialog).toBeHidden();
  } finally {
    release();
  }
  await expect(toasts(page)).toHaveText("Couldn't revoke the token. Try again.");
  expect(await countAfterToasts(page, page.getByText(/Couldn't revoke the token/))).toBe(1);
  await expect(row).toContainText(tokenMetadata.name);
});
