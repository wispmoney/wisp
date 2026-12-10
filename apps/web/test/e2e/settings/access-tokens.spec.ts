import {createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {createHookHarness} from '../../utils/hook-harness';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectWholeRowTarget,
} from '../../utils/layout';
import {overSettings} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const account = createAccount({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Alex Example',
  email: 'alex@example.com',
});
const tokenMetadata = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Example integration',
  prefix: 'wisp_pat_example',
  scopes: ['read'],
  createdAt: '2026-01-02T12:00:00.000Z',
  lastUsedAt: null,
  expiresAt: '2027-01-02T12:00:00.000Z',
};
const secret = 'wisp_pat_example_synthetic_secret_not_a_real_token';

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

test.use({storageState: {cookies: [], origins: []}});

// Dates show their year only when it isn't this one, so "today" is fixed.
const TODAY = '2026-06-15T12:00:00.000Z';

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(TODAY);
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
});

for (const width of [1440, 320]) {
  test(`creates, copies and inspects a one-time token, then revokes its access (${width}px)`, async ({
    page,
    browserName,
  }) => {
    // The whole create, copy, revoke journey, including the 2 s copy confirmation.
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 900});
    // Only Chromium lets a test read the clipboard back; WebKit still runs the copy itself.
    const canReadClipboard = browserName === 'chromium';
    if (canReadClipboard)
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    let tokens: (typeof tokenMetadata)[] = [];
    let creates = 0;
    let revokes = 0;
    await page.route('**/personal-access-tokens', async (route) => {
      if (route.request().isNavigationRequest()) return route.fallback();
      if (route.request().method() === 'POST') {
        creates++;
        expect(route.request().postDataJSON()).toEqual({
          name: tokenMetadata.name,
          expiresInDays: 365,
          password: 'example-password',
        });
        tokens = [tokenMetadata];
        return route.fulfill({status: 201, json: {...tokenMetadata, token: secret}});
      }
      return route.fulfill({json: tokens});
    });
    await page.route('**/personal-access-tokens/*', async (route) => {
      expect(route.request().method()).toBe('DELETE');
      expect(route.request().url()).toContain(tokenMetadata.id);
      revokes++;
      tokens = [];
      await route.fulfill({status: 204});
    });
    await page.goto('/settings/integrations');
    const tokensSection = page.getByRole('region', {name: 'Access tokens', exact: true});
    const connect = page.getByTestId('mcp-connection');
    const [tokensBox, connectBox] = await Promise.all([boxOf(tokensSection), boxOf(connect)]);
    expect(connectBox.y - (tokensBox.y + tokensBox.height)).toBeCloseTo(40, 0);
    const tools = connect.getByRole('radiogroup', {name: 'Your AI tool'});
    await expect(tools).toBeHidden();
    await connect.getByText('How to connect an AI tool', {exact: true}).click();
    await expect(connect).toContainText(
      'Choose your AI tool. Any tool that accepts an access token works.',
    );
    // Each logo's hidden title is part of the text, so match on how each label ends.
    await expect(tools.getByRole('radio')).toHaveText([
      /Claude app$/,
      /Claude Code$/,
      /Codex$/,
      /GitHub Copilot$/,
      /Cursor$/,
      /Other tool$/,
    ]);
    const forDevelopers = tools.getByRole('heading', {name: 'For developers', exact: true});
    const [claudeAppBox, developersBox, claudeCodeBox] = await Promise.all([
      boxOf(tools.getByRole('radio', {name: 'Claude app'})),
      boxOf(forDevelopers),
      boxOf(tools.getByRole('radio', {name: 'Claude Code'})),
    ]);
    expect(developersBox.y).toBeGreaterThan(claudeAppBox.y + claudeAppBox.height - 1);
    expect(claudeCodeBox.y).toBeGreaterThan(developersBox.y + developersBox.height - 1);
    await expect(tools.getByRole('radio', {name: 'Claude app'})).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const primaryEdge = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.className = 'border border-primary';
      document.body.append(probe);
      const color = getComputedStyle(probe).borderTopColor;
      probe.remove();
      return color;
    });
    await expect(tools.getByRole('radio', {name: 'Claude app'})).toHaveCSS(
      'border-top-color',
      primaryEdge,
    );
    await expect(tools.getByRole('radio', {name: 'Claude Code'})).not.toHaveCSS(
      'border-top-color',
      primaryEdge,
    );
    const serverUrl = new URL(`${API_URL.replace(/\/+$/, '')}/mcp`, page.url()).href;
    const steps = connect.getByRole('list', {name: 'Connection steps'}).getByRole('listitem');
    await expect(steps).toHaveText([
      /Create an access token/,
      /Add Wisp to Claude/,
      /Log in with your token/,
    ]);
    await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(
      serverUrl,
    );
    await expect(steps.nth(1)).toContainText('Wisp also works in the Claude desktop app.');
    await expect(steps.nth(1)).toContainText(
      'In Claude, open Plugins. Choose Add, then Add custom connector. Enter this URL and choose Continue.',
    );
    await expect(steps.nth(2)).toContainText(
      'Choose API key and paste your token. Keep Send as on Authorization: Bearer, then choose Add.',
    );
    const firstForClaude = connect.getByRole('button', {name: 'Create token', exact: true});
    await firstForClaude.click();
    const firstDialog = page.getByRole('dialog', {name: 'Create access token', exact: true});
    await expect(firstDialog.getByRole('combobox', {name: 'Expiration'})).toHaveText('1 year');
    await firstDialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(firstDialog).toBeHidden();
    await expect(firstForClaude).toBeFocused();
    await tools.getByRole('radio', {name: 'Claude Code'}).click();
    // The token lives only in the shell profile; the command stores a reference to it, never the token itself.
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
    const claudeCommand = `claude mcp add --transport http --scope user wisp ${serverUrl} --header 'Authorization: Bearer \${WISP_TOKEN}'`;
    await expect(connect.getByRole('figure', {name: 'Command'}).locator('code')).toHaveText(
      claudeCommand,
    );
    const copyCommand = connect.getByRole('button', {name: 'Copy Command', exact: true});
    if (width < 768) expect((await copyCommand.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await copyCommand.click();
    await expect(copyCommand).toHaveText('Copied');
    if (canReadClipboard) {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(claudeCommand);
    }
    await expect(copyCommand).toHaveText('Copy', {timeout: 4000});
    await tools.getByRole('radio', {name: 'GitHub Copilot'}).click();
    await expect(steps).toHaveText([/Create an access token/, /Add Wisp to Copilot in VS Code/]);
    const vsCodeLink = await connect
      .getByRole('link', {name: 'Install in VS Code', exact: true})
      .getAttribute('href');
    expect(vsCodeLink).toMatch(/^vscode:mcp\/install\?/);
    expect(JSON.parse(decodeURIComponent(vsCodeLink!.split('?')[1]))).toEqual({
      name: 'wisp',
      type: 'http',
      url: serverUrl,
      headers: {Authorization: 'Bearer ${input:wisp-token}'},
      inputs: [
        {type: 'promptString', id: 'wisp-token', description: 'Wisp access token', password: true},
      ],
    });
    await tools.getByRole('radio', {name: 'Codex'}).click();
    await expect(connect.getByRole('figure', {name: 'config.toml'}).locator('code')).toHaveText(
      `[mcp_servers.wisp]\nurl = "${serverUrl}"\nbearer_token_env_var = "WISP_TOKEN"`,
    );
    await tools.getByRole('radio', {name: 'Cursor'}).click();
    const cursorLink = await connect
      .getByRole('link', {name: 'Install in Cursor', exact: true})
      .getAttribute('href');
    const cursorConfig = new URL(cursorLink!).searchParams.get('config')!;
    expect(cursorLink).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=wisp&/);
    expect(JSON.parse(Buffer.from(cursorConfig, 'base64').toString())).toEqual({
      url: serverUrl,
      headers: {Authorization: 'Bearer ${env:WISP_TOKEN}'},
    });
    await tools.getByRole('radio', {name: 'Other tool'}).click();
    await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(
      serverUrl,
    );
    await expectNoHorizontalOverflow(page);
    await expect(page.getByRole('heading', {name: 'No access tokens yet'})).toBeVisible();
    await expect(tokensSection).toContainText(
      "Access tokens let AI tools, such as the Claude app, read your accounts and transactions. They can't change anything.",
    );
    await expect(steps.first()).toHaveText(/Create an access token\s*Use Create token above\.$/);
    await expect(connect.getByRole('button', {name: 'Create token', exact: true})).toHaveCount(0);
    const createInSection = tokensSection.getByRole('button', {name: 'Create token', exact: true});
    await expect(createInSection).toHaveCount(1);
    const primaryBackground = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.className = 'bg-primary';
      document.body.append(probe);
      const background = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return background;
    });
    await expect(createInSection).toHaveCSS('background-color', primaryBackground);
    await createInSection.click();
    const dialog = overSettings(page);
    const expectPhoneActions = async () => {
      if (width >= 768) return;
      const heights = await dialog
        .getByRole('button')
        .evaluateAll((buttons) =>
          buttons.map((button) => parseFloat(getComputedStyle(button).height)),
        );
      for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
    };
    await expectPhoneActions();
    await dialog.getByLabel('Name', {exact: true}).fill(`  ${tokenMetadata.name}  `);
    await dialog.getByLabel('Your password', {exact: true}).fill('example-password');
    const expiration = dialog.getByRole('combobox', {name: 'Expiration'});
    await expect(expiration).toHaveText('90 days');
    await expiration.click();
    await expect(page.getByRole('option')).toHaveText([
      '30 days',
      '90 days',
      '1 year',
      'No expiration',
    ]);
    await page.getByRole('option', {name: '1 year', exact: true}).click();
    await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
    await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(secret);
    await expectPhoneActions();
    await expect(dialog).toContainText("You won't see it again.");
    const field = dialog.getByLabel('Access token', {exact: true});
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
    ).toEqual([0, secret.length]);
    const fieldFrame = field.locator('xpath=..');
    const ringless = async () =>
      expect(await fieldFrame.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
    await ringless();
    await copyButton.click();
    await ringless();
    await expect(dialog.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    if (canReadClipboard) {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(secret);
    }
    // The confirmation is brief, so the action is ready again for another copy.
    await expect(dialog.getByRole('button', {name: 'Copy token', exact: true})).toBeVisible({
      timeout: 4000,
    });
    const storage = await page.evaluate(() => ({
      local: {...localStorage},
      session: {...sessionStorage},
      url: location.href,
    }));
    expect(JSON.stringify(storage)).not.toContain(secret);
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(dialog).toBeHidden();
    const row = page.getByTestId('access-token-row');
    const viewToken = page.getByRole('button', {name: tokenMetadata.name});
    await expect(viewToken).toHaveText(
      /^Example integration\s*Never used\s*·\s*Expires 2 Jan 2027$/,
    );
    await expect(row.getByTestId('access-token-icon')).toBeVisible();
    await expectWholeRowTarget(row);
    await expect(row.getByTestId('access-token-usage')).toHaveText('Never used');
    const nameBox = await viewToken.getByText(tokenMetadata.name, {exact: true}).boundingBox();
    const usageBox = await row.getByTestId('access-token-usage').boundingBox();
    expect(usageBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height);
    const headerCreate = createInSection;
    await expect(headerCreate).toHaveCount(1);
    await expect(connect.getByRole('button', {name: 'Create token', exact: true})).toHaveCount(1);
    const createBox = (await headerCreate.boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    if (width < 768) {
      await expect(headerCreate.getByText('Create token')).toHaveCSS('color', primaryBackground);
      expect(createBox.y).toBeCloseTo(rowBox.y + rowBox.height, 0);
      expect(createBox.width).toBeCloseTo(rowBox.width, 0);
    } else {
      await expect(headerCreate).toHaveCSS('background-color', primaryBackground);
      expect(createBox.y).toBeLessThan(rowBox.y);
      await expect(row).toHaveCSS('border-bottom-width', '0px');
    }
    const expectHeadingRhythm = async () => {
      const heading = await tokensSection.evaluate((section) => {
        const title = section.querySelector('h2')!;
        const description = section.querySelector('h2 ~ p')!;
        const list = section.querySelector('[data-testid=access-token-row]')!.parentElement!;
        const [titleBox, descriptionBox] = [title, description].map((element) =>
          element.getBoundingClientRect(),
        );
        const descriptionLine = parseFloat(getComputedStyle(description).lineHeight);
        return {
          // A stretched heading would add space inside the title and description instead of between them.
          titleSpare: titleBox.height - parseFloat(getComputedStyle(title).lineHeight),
          descriptionSpare: Math.round(descriptionBox.height) % descriptionLine,
          descriptionGap: descriptionBox.top - titleBox.bottom,
          contentGap: list.getBoundingClientRect().top - descriptionBox.bottom,
        };
      });
      expect(heading.titleSpare).toBeCloseTo(0, 0);
      expect(heading.descriptionSpare).toBeCloseTo(0, 0);
      expect(heading.descriptionGap).toBeCloseTo(2, 0);
      expect(heading.contentGap).toBeCloseTo(12, 0);
    };
    await expectHeadingRhythm();
    await expect(headerCreate).toBeFocused();
    await expect(page.locator('body')).not.toContainText(secret);
    await headerCreate.click();
    const reopened = page.getByRole('dialog', {name: 'Create access token', exact: true});
    await expect(reopened.getByLabel('Name', {exact: true})).toHaveValue('');
    await expect(reopened.getByRole('combobox', {name: 'Expiration'})).toHaveText('90 days');
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    await reopened.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(reopened).toBeHidden();
    await expect(headerCreate).toBeFocused();
    await tools.getByRole('radio', {name: 'Claude app'}).click();
    const createInSteps = connect.getByRole('button', {name: 'Create token', exact: true});
    await createInSteps.click();
    const forClaude = page.getByRole('dialog', {name: 'Create access token', exact: true});
    await expect(forClaude.getByRole('combobox', {name: 'Expiration'})).toHaveText('1 year');
    await forClaude.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(forClaude).toBeHidden();
    await expect(createInSteps).toBeFocused();
    await viewToken.focus();
    await page.keyboard.press('Enter');
    const details = page.getByRole('dialog', {name: tokenMetadata.name, exact: true});
    await expect(details).toBeVisible();
    if (width < 768) {
      await expect(details).toHaveAttribute('data-vaul-drawer', '');
      await expect
        .poll(async () => {
          const box = await details.boundingBox();
          return box !== null && Math.abs(box.y + box.height - 900) <= 1;
        })
        .toBe(true);
    }
    await expect(details).toContainText('Read-only · Expires 2 Jan 2027');
    await expect(details.locator('dt')).toHaveText(['Starts with', 'Created', 'Last used']);
    await expect(details.locator('dd')).toHaveText([
      `${tokenMetadata.prefix}…`,
      /^2 Jan, \d{2}:\d{2}$/,
      'Never used',
    ]);
    await expect(details).not.toContainText(secret);
    await expectPhoneActions();
    await animationsSettled(details);
    const revokeBox = (await details.getByRole('button', {name: /^Revoke /}).boundingBox())!;
    const lastRowBox = (await details.locator('dl > div').last().boundingBox())!;
    expect(revokeBox.y).toBeGreaterThan(lastRowBox.y + lastRowBox.height);
    expect(revokeBox.x + revokeBox.width).toBeCloseTo(lastRowBox.x + lastRowBox.width, 0);
    if (width < 768) expect(revokeBox.width).toBeCloseTo(lastRowBox.width, 0);
    else expect(revokeBox.width).toBeLessThan(lastRowBox.width / 2);
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await expect(viewToken).toBeFocused();
    await page.reload();
    await expect(row).toContainText(tokenMetadata.name);
    await expect(page.locator('body')).not.toContainText(secret);
    await expect(page.getByLabel('Access token', {exact: true})).toHaveCount(0);
    await viewToken.click();
    await details.getByRole('button', {name: /^Revoke /}).click();
    const confirmation = page.getByRole('dialog', {name: 'Revoke access token', exact: true});
    await expect(confirmation).toContainText(tokenMetadata.name);
    await expectPhoneActions();
    await confirmation.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(confirmation).toBeHidden();
    await expect(details).toBeVisible();
    expect(revokes).toBe(0);
    await details.getByRole('button', {name: /^Revoke /}).click();
    await confirmation.getByRole('button', {name: 'Revoke token', exact: true}).click();
    await expect(details).toBeHidden();
    await expect(row).toHaveCount(0);
    await expect(page.getByRole('heading', {name: 'No access tokens yet'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', {name: 'No access tokens yet'})).toBeVisible();
    expect(creates).toBe(1);
    expect(revokes).toBe(1);
    await expectNoHorizontalOverflow(page);
  });
}

test('a setup step that cannot be copied says so and keeps its text there to select', async ({
  page,
}) => {
  await page.route('**/personal-access-tokens', (route) => route.fulfill({json: []}));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () => Promise.reject(new Error('Synthetic clipboard refusal')),
      },
    });
  });
  await page.goto('/settings/integrations');
  const connect = page.getByTestId('mcp-connection');
  await connect.getByText('How to connect an AI tool', {exact: true}).click();
  await connect.getByRole('radio', {name: 'Other tool'}).click();
  await connect.getByRole('button', {name: 'Copy Server URL', exact: true}).click();
  await expect(connect.getByRole('alert')).toHaveText(
    'Could not copy. Select the text and copy it manually.',
  );
  await expect(connect.getByRole('alert').locator('[data-slot=alert-description]')).toHaveCSS(
    'color',
    await page.evaluate(() => getComputedStyle(document.body).color),
  );
  expect(await countAfterToasts(page, page.getByText(/Could not copy/))).toBe(1);
  await expect(connect.getByRole('figure', {name: 'Server URL'}).locator('code')).toHaveText(
    new URL(`${API_URL.replace(/\/+$/, '')}/mcp`, page.url()).href,
  );
});

test('validates names, keeps creation open while pending, and offers manual copy when the clipboard is unavailable', async ({
  page,
}) => {
  let creates = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let releaseRefresh!: () => void;
  const refreshing = new Promise<void>((resolve) => (releaseRefresh = resolve));
  await page.route('**/personal-access-tokens', async (route) => {
    if (route.request().method() !== 'POST') {
      if (creates > 0) await refreshing;
      return route.fulfill({json: creates > 0 ? [tokenMetadata] : []});
    }
    creates++;
    await held;
    return route.fulfill({status: 201, json: {...tokenMetadata, token: secret}});
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () => Promise.reject(new Error('Synthetic clipboard refusal')),
      },
    });
  });
  await page.goto('/settings/integrations');
  const trigger = page
    .getByRole('region', {name: 'Access tokens', exact: true})
    .getByRole('button', {name: 'Create token', exact: true});
  await trigger.click();
  const dialog = overSettings(page);
  const name = dialog.getByLabel('Name', {exact: true});
  const submit = dialog.getByRole('button', {name: 'Create token', exact: true});
  await dialog.getByLabel('Your password', {exact: true}).fill('example-password');
  await name.fill('   ');
  await submit.click();
  await expect(dialog.getByText('Enter a token name.', {exact: true})).toBeVisible();
  await name.fill('x'.repeat(101));
  await submit.click();
  await expect(dialog.getByText('Use 100 characters or fewer.', {exact: true})).toBeVisible();
  expect(creates).toBe(0);
  await name.fill('x'.repeat(100));
  await submit.click();
  await expect(dialog.getByRole('button', {name: 'Creating…', exact: true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Cancel', exact: true})).toBeDisabled();
  release();
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(secret);
  await dialog.getByRole('button', {name: 'Copy token', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText('copy it manually');
  expect(await countAfterToasts(page, page.getByText(/copy it manually/))).toBe(1);
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(secret);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  releaseRefresh();
  await trigger.click();
  await expect(name).toHaveValue('');
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  expect(creates).toBe(1);
});

test('a failed creation preserves the name for retry and clears the error when dismissed', async ({
  page,
}) => {
  let fail: 'rate-limit' | 'refused' | null = 'rate-limit';
  await page.route('**/personal-access-tokens', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({json: []});
    if (fail === 'rate-limit')
      return route.fulfill({status: 429, json: {message: 'Synthetic rate limit'}});
    return fail === 'refused'
      ? route.fulfill({status: 400, json: {message: 'Synthetic failure'}})
      : route.fulfill({status: 201, json: {...tokenMetadata, token: secret}});
  });
  await page.goto('/settings/integrations');
  const trigger = page.getByRole('button', {name: 'Create token', exact: true});
  await trigger.click();
  const dialog = overSettings(page);
  await dialog.getByLabel('Name', {exact: true}).fill(tokenMetadata.name);
  await dialog.getByLabel('Your password', {exact: true}).fill('example-password');
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  // The shared rate-limit toast reports this failure; the dialog adds nothing.
  await expect(page.locator('[data-sonner-toast]')).toHaveText(/^Too many requests/);
  await expect(dialog.getByRole('button', {name: 'Create token', exact: true})).toBeEnabled();
  expect(await countAfterToasts(page, page.getByText(/Couldn't create your token/))).toBe(0);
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
  await dialog.getByLabel('Your password', {exact: true}).fill('example-password');
  await dialog.getByRole('button', {name: 'Create token', exact: true}).click();
  await expect(dialog.getByLabel('Access token', {exact: true})).toHaveValue(secret);
});

test('retries a failed list load and retains a token until revocation succeeds', async ({page}) => {
  test.setTimeout(20_000);
  let loadFails = true;
  let revokeFails: 'rate-limit' | 'conflict' | null = 'rate-limit';
  const longName = 'W'.repeat(100);
  let tokens = [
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
  ];
  await page.route('**/personal-access-tokens', (route) =>
    loadFails
      ? route.fulfill({status: 429, json: {message: 'Synthetic rate limit'}})
      : route.fulfill({json: tokens}),
  );
  await page.route('**/personal-access-tokens/*', (route) => {
    if (revokeFails === 'rate-limit')
      return route.fulfill({status: 429, json: {message: 'Synthetic rate limit'}});
    if (revokeFails) return route.fulfill({status: 409, json: {message: 'Synthetic conflict'}});
    tokens = tokens.slice(1);
    return route.fulfill({status: 204});
  });
  await page.setViewportSize({width: 320, height: 900});
  await page.goto('/settings/integrations');
  await expect(page.getByRole('heading', {name: "Couldn't load access tokens"})).toBeVisible();
  loadFails = false;
  await page.getByRole('button', {name: 'Try again', exact: true}).click();
  const rows = page.getByTestId('access-token-row');
  await expect(rows.nth(0).getByTestId('access-token-usage')).toHaveText('Last used 3 Jan');
  await expect(rows.nth(0).getByTestId('access-token-expiry')).toHaveText('Expired');
  await expect(rows.nth(1).getByTestId('access-token-usage')).toHaveText('Last used today');
  await rows.nth(1).focus();
  await page.keyboard.press('Enter');
  const activeDetails = page.getByRole('dialog', {name: 'Example used today', exact: true});
  await expect(activeDetails).toContainText('Read-only · Never expires');
  await page.keyboard.press('Escape');
  await expect(activeDetails).toBeHidden();
  await rows.nth(0).focus();
  await page.keyboard.press('Enter');
  const expiredDetails = page.getByRole('dialog', {name: tokens[0].name, exact: true});
  await expect(expiredDetails.getByTestId('access-token-expiry')).toHaveText('Expired 1 Feb');
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({width: 568, height: 320});
  await expect
    .poll(async () => {
      const box = await expiredDetails.boundingBox();
      return box !== null && box.y >= 0 && box.y + box.height <= 320;
    })
    .toBe(true);
  await expiredDetails.hover();
  await page.mouse.wheel(0, 600);
  await expect
    .poll(() => expiredDetails.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await expect(expiredDetails.getByRole('button', {name: /^Revoke /})).toBeInViewport({ratio: 1});
  await expect(expiredDetails.getByRole('button', {name: 'Close', exact: true})).toBeInViewport({
    ratio: 1,
  });
  await page.keyboard.press('Escape');
  await expect(expiredDetails).toBeHidden();
  await page.setViewportSize({width: 320, height: 900});
  const row = rows.filter({hasText: longName});
  await expectNoHorizontalOverflow(page);
  await row.focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('dialog', {name: longName})
    .getByRole('button', {name: /^Revoke /})
    .focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {name: 'Revoke access token'});
  await dialog.getByRole('button', {name: 'Revoke token', exact: true}).click();
  // The shared rate-limit toast reports this failure; the dialog adds nothing.
  await expect(page.locator('[data-sonner-toast]')).toHaveText(/^Too many requests/);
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

test('reports a revocation that fails after its confirmation was closed', async ({page}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/personal-access-tokens', (route) => route.fulfill({json: [tokenMetadata]}));
  await page.route('**/personal-access-tokens/*', async (route) => {
    await held;
    await route.fulfill({status: 409, json: {message: 'Synthetic failure'}});
  });
  await page.goto('/settings/integrations');
  const row = page.getByTestId('access-token-row');
  await row.click();
  const details = page.getByRole('dialog', {name: tokenMetadata.name, exact: true});
  await details.getByRole('button', {name: /^Revoke /}).click();
  const dialog = page.getByRole('dialog', {name: 'Revoke access token'});
  await dialog.getByRole('button', {name: 'Revoke token', exact: true}).click();
  try {
    await expect(dialog.getByRole('button', {name: 'Revoking…', exact: true})).toBeDisabled();
    await dialog.getByRole('button', {name: 'Close', exact: true}).first().click();
    await expect(dialog).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator('[data-sonner-toast]')).toHaveText(
    "Couldn't revoke the token. Try again.",
  );
  expect(await countAfterToasts(page, page.getByText(/Couldn't revoke the token/))).toBe(1);
  await expect(row).toContainText(tokenMetadata.name);
});
