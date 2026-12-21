import type {Page} from '@playwright/test';

import {API_URL, expect, settingsDialog, test} from '../../fixtures';
import {recordCopies} from '../../utils/clipboard';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {tokenRequests} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const connectSteps = (page: Page) => page.getByRole('region', {name: 'Connect an AI tool'});
const serverUrl = (page: Page) => new URL(`${API_URL.replace(/\/+$/, '')}/mcp`, page.url()).href;

for (const {device, width, minTouchHeight} of [
  {device: 'a computer', width: 1440, minTouchHeight: 0},
  {device: 'a phone', width: 320, minTouchHeight: 44},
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
    const section = page.getByRole('region', {name: 'Access tokens', exact: true});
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

  test(`on ${device}, GitHub Copilot's steps link to an install in VS Code that asks for the token`, async ({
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
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, Codex's steps show its config.toml entry`, async ({
    page,
    freshAccount: _account,
  }) => {
    const requests = tokenRequests(page);
    const {connect, tools, url} = await openSteps(page);
    await tools.getByRole('radio', {name: 'Codex'}).click();
    await expect(connect.getByRole('figure', {name: 'config.toml'}).locator('code')).toHaveText(
      `[mcp_servers.wisp]\nurl = "${url}"\nbearer_token_env_var = "WISP_TOKEN"`,
    );
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, Cursor's steps link to an install that reads the token from the environment`, async ({
    page,
    freshAccount: _account,
  }) => {
    const requests = tokenRequests(page);
    const {connect, tools, url} = await openSteps(page);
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
    expect(requests).not.toContain('POST');
  });

  test(`on ${device}, the steps for another tool show the server URL and one Create token`, async ({
    page,
    freshAccount: _account,
  }) => {
    const requests = tokenRequests(page);
    const {connect, tools, url} = await openSteps(page);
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
