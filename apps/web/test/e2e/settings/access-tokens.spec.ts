import type {Locator, Page} from '@playwright/test';
import type {
  CodedErrorResponse,
  CreatedPersonalAccessToken,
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
import {createHookHarness} from '../../utils/hook-harness';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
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
const connectSteps = (page: Page) => page.getByRole('region', {name: 'Connect an AI tool'});
const revokeDialog = (page: Page) => page.getByRole('dialog', {name: /^Revoke .*\?$/});
const serverUrl = (page: Page) => new URL(`${API_URL.replace(/\/+$/, '')}/mcp`, page.url()).href;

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

function tokenRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/personal-access-tokens'))
      requests.push(request.method());
  });
  return requests;
}

async function minimumButtonHeight(root: Locator) {
  const heights = await root
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => parseFloat(getComputedStyle(button).height)));
  return Math.min(...heights);
}

test('delivers the created secret only to the dialog, keeping query and mutation caches secret-free', async () => {
  const {client, renderHook} = createHookHarness({
    '@/utils/api': {api: {post: () => Promise.resolve({...tokenMetadata, token: secret})}},
    sonner: {toast: {}},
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

for (const {device, width, minTouchHeight, drawer, picker, choice, selected} of [
  {
    device: 'a computer',
    width: 1440,
    minTouchHeight: 0,
    drawer: false,
    picker: (page: Page) => page.getByRole('listbox'),
    choice: 'option',
    selected: 'aria-selected',
  },
  {
    device: 'a phone',
    width: 320,
    minTouchHeight: 44,
    drawer: true,
    picker: (page: Page) => page.getByRole('dialog', {name: 'Expiration'}),
    choice: 'radio',
    selected: 'aria-checked',
  },
] as const) {
  const stepsOf = (page: Page) => {
    const connect = connectSteps(page);
    return {
      connect,
      tools: connect.getByRole('radiogroup', {name: 'Your AI tool'}),
      steps: connect.getByRole('list', {name: 'Connection steps'}).getByRole('listitem'),
      url: serverUrl(page),
    };
  };
  const openSteps = async (page: Page) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/integrations');
    await connectSteps(page).getByRole('button', {name: 'Show steps', exact: true}).click();
    return stepsOf(page);
  };

  test(`on ${device}, Show steps lists the AI tools and the Claude app's steps, whose Create token picks a year`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const section = tokensSection(page);
    const connect = connectSteps(page);
    await expect(connect).toBeVisible();
    await animationsSettled(settingsDialog(page).root);
    const [tokensBox, connectBox] = await Promise.all([boxOf(section), boxOf(connect)]);
    expect(connectBox.y - (tokensBox.y + tokensBox.height)).toBeCloseTo(32, 0);
    const tools = connect.getByRole('radiogroup', {name: 'Your AI tool'});
    await expect(tools).toBeHidden();
    await expect(connect.getByRole('heading', {name: 'Connect an AI tool'})).toBeVisible();
    await connect.getByRole('button', {name: 'Show steps', exact: true}).click();
    await expect(connect.getByRole('button', {name: 'Hide steps', exact: true})).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(connect).toContainText(
      'Choose your AI tool. Any tool that accepts an access token works.',
    );
    await expect(tools.getByRole('radio')).toHaveText([
      /Claude app$/,
      /Claude Code$/,
      /Codex$/,
      /GitHub Copilot$/,
      /Cursor$/,
      /Other$/,
    ]);
    await expect(tools.getByRole('radio', {name: 'Claude app'})).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const {steps, url} = stepsOf(page);
    await expect(steps).toHaveText([
      /Create an access token/,
      /Add Wisp to Claude/,
      /Log in with your token/,
    ]);
    await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(url);
    await expect(steps.nth(1)).toContainText('Wisp also works in the Claude desktop app.');
    await expect(steps.nth(1)).toContainText(
      'In Claude, open Plugins. Choose Add, then Add custom connector. Enter this URL and choose Continue.',
    );
    await expect(steps.nth(2)).toContainText(
      'Choose API key and paste your token. Keep Send as on Authorization: Bearer, then choose Add.',
    );
    const firstForClaude = connect.getByRole('button', {name: 'Create token', exact: true});
    await firstForClaude.click();
    const dialog = settingsDialog(page).root.getByRole('region', {name: 'New access token'});
    await expect(dialog.getByRole('combobox', {name: 'Expiration'})).toHaveText('1 year');
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(firstForClaude).toBeFocused();
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, Claude Code's steps keep the token in the environment and copy the command that adds Wisp`, async ({
    page,
    freshAccount: _account,
  }) => {
    const copies = await recordCopies(page);
    const requests = tokenRequests(page);
    const {connect, tools, steps, url} = await openSteps(page);
    await tools.getByRole('radio', {name: 'Claude Code'}).click();
    await expect(steps).toHaveText([
      /Create an access token/,
      /Keep your token where Claude Code can read it/,
      /Add Wisp to Claude Code/,
    ]);
    await expect(
      connect.getByRole('figure', {name: 'Shell profile', exact: true}).locator('code'),
    ).toHaveText('export WISP_TOKEN="<your token>"');
    await expect(connect.getByRole('figure', {name: 'PowerShell'}).locator('code')).toHaveText(
      "[Environment]::SetEnvironmentVariable('WISP_TOKEN', (Read-Host 'Wisp token'), 'User')",
    );
    const claudeCommand = `claude mcp add --transport http --scope user wisp ${url} --header 'Authorization: Bearer \${WISP_TOKEN}'`;
    await expect(connect.getByRole('figure', {name: 'Command'}).locator('code')).toHaveText(
      claudeCommand,
    );
    const copyCommand = connect.getByRole('button', {name: 'Copy Command', exact: true});
    expect((await copyCommand.boundingBox())!.height).toBeGreaterThanOrEqual(minTouchHeight);
    await copyCommand.click();
    await expect(copyCommand).toHaveText('Copied');
    expect(await copies()).toEqual([claudeCommand]);
    await expect(copyCommand).toHaveText('Copy', {timeout: 4000});
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, the steps for Copilot, Codex, Cursor and Other show each tool's own link or settings`, async ({
    page,
    freshAccount: _account,
  }) => {
    const requests = tokenRequests(page);
    const {connect, tools, steps, url} = await openSteps(page);
    await tools.getByRole('radio', {name: 'GitHub Copilot'}).click();
    await expect(steps).toHaveText([/Create an access token/, /Add Wisp to Copilot in VS Code/]);
    const vsCodeLink = await connect
      .getByRole('link', {name: 'Install in VS Code', exact: true})
      .getAttribute('href');
    expect(vsCodeLink).toMatch(/^vscode:mcp\/install\?/);
    expect(JSON.parse(decodeURIComponent(vsCodeLink!.split('?')[1]))).toEqual({
      name: 'wisp',
      type: 'http',
      url,
      headers: {Authorization: 'Bearer ${input:wisp-token}'},
      inputs: [
        {type: 'promptString', id: 'wisp-token', description: 'Wisp access token', password: true},
      ],
    });
    await tools.getByRole('radio', {name: 'Codex'}).click();
    await expect(connect.getByRole('figure', {name: 'config.toml'}).locator('code')).toHaveText(
      `[mcp_servers.wisp]\nurl = "${url}"\nbearer_token_env_var = "WISP_TOKEN"`,
    );
    await tools.getByRole('radio', {name: 'Cursor'}).click();
    const cursorLink = await connect
      .getByRole('link', {name: 'Install in Cursor', exact: true})
      .getAttribute('href');
    const cursorConfig = new URL(cursorLink!).searchParams.get('config')!;
    expect(cursorLink).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=wisp&/);
    expect(JSON.parse(Buffer.from(cursorConfig, 'base64').toString())).toEqual({
      url,
      headers: {Authorization: 'Bearer ${env:WISP_TOKEN}'},
    });
    await tools.getByRole('radio', {name: 'Other'}).click();
    await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(url);
    await expect(connect.getByRole('button', {name: 'Create token', exact: true})).toHaveCount(1);
    await expectNoHorizontalOverflow(page);
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, back on the Claude app after another tool, Create token still picks a year`, async ({
    page,
    freshAccount: _account,
  }) => {
    const requests = tokenRequests(page);
    const {connect, tools} = await openSteps(page);
    await tools.getByRole('radio', {name: 'Other'}).click();
    await expect(tools.getByRole('radio', {name: 'Other'})).toHaveAttribute('aria-checked', 'true');
    const dialog = settingsDialog(page).root.getByRole('region', {name: 'New access token'});
    await tools.getByRole('radio', {name: 'Claude app'}).click();
    const createInSteps = connect.getByRole('button', {name: 'Create token', exact: true});
    await createInSteps.click();
    await expect(dialog.getByRole('combobox', {name: 'Expiration'})).toHaveText('1 year');
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(createInSteps).toBeFocused();
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, creates a token, shows and copies its secret only in the dialog, then lists it`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width, height: 900});
    const copies = await recordCopies(page);
    const requests = tokenRequests(page);
    await page.goto('/settings/integrations');
    const section = tokensSection(page);
    const dialog = settingsDialog(page).root.getByRole('region', {name: 'New access token'});
    await expect(section.getByText('No access tokens yet.')).toBeVisible();
    await expect(section).toContainText(
      "Connect an AI tool to ask about your spending. It can read everything in your account, but can't change anything.",
    );
    const createInSection = section.getByRole('button', {name: 'New token', exact: true});
    await createInSection.click();
    await expect(section).toBeHidden();
    expect(await minimumButtonHeight(dialog)).toBeGreaterThanOrEqual(minTouchHeight);
    await dialog.getByLabel('Name', {exact: true}).fill(`  ${tokenMetadata.name}  `);
    await dialog.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const expiration = dialog.getByRole('combobox', {name: 'Expiration'});
    await expect(expiration).toHaveText('90 days');
    await expiration.click();
    const list = picker(page);
    const lifetimes = list.getByRole(choice);
    await expect(lifetimes).toHaveText(['30 days', '90 days', '1 year', 'No expiration']);
    await expect(lifetimes.nth(1)).toHaveAttribute(selected, 'true');
    await expect(lifetimes.nth(1)).toBeFocused();
    await lifetimes.nth(2).click();
    await expect(list).toBeHidden();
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
    const copyButton = dialog.getByRole('button', {name: 'Copy token', exact: true});
    expect(await field.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono/i);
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
    await copyButton.click();
    await ringless();
    await expect(dialog.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    expect(await copies()).toEqual([created.token]);
    await expect(dialog.getByRole('button', {name: 'Copy token', exact: true})).toBeVisible({
      timeout: 4000,
    });
    const storage = await page.evaluate(() => ({
      local: {...localStorage},
      session: {...sessionStorage},
      url: location.href,
    }));
    expect(JSON.stringify(storage)).not.toContain(created.token);
    await expectNoHorizontalOverflow(page);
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
    await expect(page.locator('body')).not.toContainText(created.token);
    await createInSection.click();
    await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue('');
    await expect(dialog.getByRole('combobox', {name: 'Expiration'})).toHaveText('90 days');
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(createInSection).toBeFocused();
    await page.reload();
    await expect(row).toContainText(tokenMetadata.name);
    await expect(page.locator('body')).not.toContainText(created.token);
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    expect(requests.filter((method) => method === 'POST')).toHaveLength(1);
  });

  test(`on ${device}, the revocation dialog shows the token's details, and Escape or Cancel keeps the token`, async ({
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
    await expect(page.locator('body')).not.toContainText(created.token);
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    await revoke.click();
    await confirmation.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(confirmation).toBeHidden();
    expect(requests).not.toContain('DELETE');
    await expect(row).toContainText(tokenMetadata.name);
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
    await expectNoHorizontalOverflow(page);
  });
}

test('a setup step that cannot be copied says so and keeps its text there to select', async ({
  page,
  freshAccount: _account,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () => Promise.reject(new Error('Synthetic clipboard refusal')),
      },
    });
  });
  await page.goto('/settings/integrations');
  const connect = connectSteps(page);
  await connect.getByRole('button', {name: 'Show steps', exact: true}).click();
  await connect.getByRole('radio', {name: 'Other'}).click();
  await connect.getByRole('button', {name: 'Copy Server URL', exact: true}).click();
  await expect(connect.getByRole('alert')).toHaveText(
    "Couldn't copy. Select the text and copy it.",
  );
  await expect(connect.getByRole('alert').locator('[data-slot=alert-description]')).toHaveCSS(
    'color',
    await page.evaluate(() => getComputedStyle(document.body).color),
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't copy/))).toBe(1);
  await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(
    serverUrl(page),
  );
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
  const dialog = settingsDialog(page).root.getByRole('region', {name: 'New access token'});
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
    await expect(dialog.getByRole('button', {name: 'Cancel', exact: true})).toBeDisabled();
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
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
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
  const dialog = settingsDialog(page).root.getByRole('region', {name: 'New access token'});
  const password = dialog.getByLabel('Current password', {exact: true});
  await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
  await password.fill('not-the-password');
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(toasts(page)).toHaveText(/^Too many requests/);
  await expect(dialog.getByRole('button', {name: 'Create token', exact: true})).toBeEnabled();
  expect(await countAfterToasts(page, page.getByText(/Couldn't create your token/))).toBe(0);
  fail = null;
  const refusal = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/personal-access-tokens'),
  );
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  expect(((await (await refusal).json()) as CodedErrorResponse<string>).code).toBe(
    'invalid_password',
  );
  const wrongPassword = 'That password is wrong. Try again.';
  await expect(dialog.getByText(wrongPassword, {exact: true})).toBeVisible();
  expect(await countAfterToasts(page, page.getByText(wrongPassword, {exact: true}))).toBe(1);
  fail = 'refused';
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText("Couldn't create your token");
  expect(await countAfterToasts(page, page.getByText(/Couldn't create your token/))).toBe(1);
  await expect(dialog.getByLabel('Name', {exact: true})).toHaveValue(tokenMetadata.name);
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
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
