import type {Locator, Page} from '@playwright/test';
import {
  AUTH_ERROR_MESSAGES,
  type TwoFactorEnableRequest,
  type TwoFactorSetup,
  type TwoFactorSetupRequest,
} from '@wisp/contracts';
import {readFile} from 'node:fs/promises';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataSheet,
  expect,
  home,
  loginForm,
  settingsDialog,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {MALFORMED_REQUEST, errorReply, holdRequests} from '../../utils/api-mocks';
import {recordCopies} from '../../utils/clipboard';
import {expectNoHorizontalOverflow, expectTheme, storeTheme} from '../../utils/layout';
import {expectAskedAgain} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {authenticatorCode} from '../../utils/two-factor';

async function expectWrongPasswordOnce(form: Locator) {
  const message = 'That password is wrong. Enter your current password.';
  await expectAskedAgain(form.getByLabel('Current password', {exact: true}), message);
}

const scrollsSideways = (dialog: Locator) =>
  dialog.evaluate((element) => element.scrollWidth > element.clientWidth);

async function edgeColours(qrCode: Locator) {
  const png = (await qrCode.screenshot()).toString('base64');
  return qrCode.page().evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const {width, height} = image;
    const points = [
      [width / 2, 8],
      [width / 2, height - 9],
      [8, height / 2],
      [width - 9, height / 2],
    ];
    return points.map(([x, y]) => {
      const [r, g, b] = context.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    });
  }, png);
}

async function turnOnThroughApi(page: Page, password: string) {
  const setup = await page.request.post(`${API_URL}/auth/two-factor/setup`, {
    data: {password} satisfies TwoFactorSetupRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  const {secret} = (await setup.json()) as TwoFactorSetup;
  const enabled = await page.request.post(`${API_URL}/auth/two-factor/enable`, {
    data: {code: authenticatorCode(secret)} satisfies TwoFactorEnableRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(enabled.ok()).toBe(true);
  return secret;
}

function securityParts(page: Page) {
  const settings = settingsDialog(page).root;
  return {
    settings,
    setup: settings.getByRole('region', {name: 'Two-factor setup'}),
    state: settings.locator('#setting-two-factor'),
    turnOn: settings.getByRole('button', {name: 'Turn on two-factor authentication', exact: true}),
    turnOffButton: settings.getByRole('button', {
      name: 'Turn off two-factor authentication',
      exact: true,
    }),
  };
}

async function startSetup(page: Page, password: string) {
  await page.setViewportSize({width: 320, height: 800});
  await storeTheme(page, 'dark');
  await page.goto('/');
  await page.getByRole('link', {name: 'Settings', exact: true}).filter({visible: true}).click();
  const parts = securityParts(page);
  await parts.settings
    .getByRole('navigation', {name: 'Settings sections'})
    .getByRole('link', {name: /^Security/})
    .click();
  await parts.turnOn.click();
  await parts.setup.getByLabel('Current password', {exact: true}).fill(password);
  const started = page.waitForResponse(
    (response) => response.url().endsWith('/auth/two-factor/setup') && response.ok(),
  );
  await parts.setup.getByRole('button', {name: 'Continue', exact: true}).click();
  const {secret} = (await (await started).json()) as TwoFactorSetup;
  return {...parts, secret};
}

test.describe('Settings: two-factor authentication', () => {
  test('Security shows it off, and turning it on asks for the password, reports a wrong one and a failed start, and holds the setup open while it starts', async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width: 320, height: 800});
    await storeTheme(page, 'dark');
    await page.goto('/');
    await page.getByRole('link', {name: 'Settings', exact: true}).filter({visible: true}).click();
    const {settings, setup, state, turnOn} = securityParts(page);
    await settings
      .getByRole('navigation', {name: 'Settings sections'})
      .getByRole('link', {name: /^Security/})
      .click();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expectTheme(page, 'dark');
    await expect(state).toContainText('Two-factorOffTurn on');
    await expect(turnOn).toHaveText('Turn on');
    await expectAccessible(page);

    await turnOn.click();
    await expect(setup.getByLabel('Current password', {exact: true})).toBeFocused();
    const password = setup.getByLabel('Current password', {exact: true});
    await password.fill('example-wrong-password');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    await expectWrongPasswordOnce(setup);
    await password.fill(freshAccount.password);
    await errorReply(page, '**/auth/two-factor/setup');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    const setupFailure = "Couldn't start setting up two-factor authentication. Try again.";
    await expect(setup.getByRole('alert')).toHaveText(setupFailure);
    expect(await countAfterToasts(page, page.getByText(setupFailure))).toBe(1);
    await page.unroute('**/auth/two-factor/setup');
    const releaseSetup = await holdRequests(page, '**/auth/two-factor/setup');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    try {
      await expect(settings.getByRole('button', {name: 'Back to Security'})).toBeDisabled();
      await expect(setup.getByRole('button', {name: 'Cancel', exact: true})).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(setup).toBeVisible();
    } finally {
      releaseSetup();
    }
    await expect(setup.getByRole('button', {name: 'Show QR code', exact: true})).toBeVisible();
  });

  test('setup shows a white-edged QR code on request and a key to copy, inside 320px, and both side by side at 1280px', async ({
    page,
    freshAccount,
  }) => {
    const copies = await recordCopies(page);
    const {setup, secret} = await startSetup(page, freshAccount.password);
    const qrCode = setup.getByRole('img', {name: 'QR code for your authenticator app'});
    await expect(setup.getByRole('link', {name: 'Open authenticator app'})).toHaveAttribute(
      'href',
      /^otpauth:\/\/totp\//,
    );
    await expect(qrCode).toBeHidden();
    await setup.getByRole('button', {name: 'Show QR code', exact: true}).click();
    await expect(qrCode).toBeVisible();
    expect(await edgeColours(qrCode)).toEqual(Array(4).fill('rgb(255, 255, 255)'));
    const key = setup.getByRole('group', {name: 'Setup key'}).getByText(/^[A-Z2-7]{32}$/);
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    expect(await scrollsSideways(setup)).toBe(false);
    await expect(key).toHaveText(secret);
    await setup.getByRole('button', {name: 'Hide QR code', exact: true}).click();
    await expect(qrCode).toBeHidden();
    await page.setViewportSize({width: 1280, height: 800});
    await expect(qrCode).toBeVisible();
    await expect(key).toBeVisible();
    await page.setViewportSize({width: 320, height: 800});
    await setup.getByRole('button', {name: 'Copy key', exact: true}).click();
    await expect(setup.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    expect(await copies()).toEqual([secret]);
    await expect(
      setup.getByText('Enter the 6-digit code from your authenticator app.'),
    ).toHaveCount(0);
  });

  test('a wrong code is refused, a failed turn-on is reported once, and turning on holds Settings open until it ends', async ({
    page,
    freshAccount,
  }) => {
    const {settings, setup, secret} = await startSetup(page, freshAccount.password);
    const code = setup.getByLabel('6-digit code', {exact: true});
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await code.fill('000000');
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expectAskedAgain(
      code,
      "That code didn't work. Enter a new code from your authenticator app.",
    );
    await code.clear();
    await code.fill(authenticatorCode(secret));
    await errorReply(page, '**/auth/two-factor/enable', {status: 400, body: MALFORMED_REQUEST});
    await errorReply(page, '**/auth/two-factor/enable', {
      status: 400,
      times: 1,
      body: {
        statusCode: 400,
        code: 'two_factor_setup_expired',
        message: AUTH_ERROR_MESSAGES.two_factor_setup_expired,
      },
    });
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expect(setup.getByRole('alert')).toHaveText(
      'This setup expired. Start again to get a new QR code.',
    );
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const failure = "Couldn't turn on two-factor authentication. Try again.";
    await expect(setup.getByRole('alert')).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await page.unroute('**/auth/two-factor/enable');
    const release = await holdRequests(page, '**/auth/two-factor/enable');
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    try {
      await expect(setup.getByRole('button', {name: 'Turning on…'})).toBeDisabled();
      await expect(settings.getByRole('button', {name: 'Back to Security'})).toBeDisabled();
      await expect(settings.getByRole('button', {name: 'Close Settings'})).toBeDisabled();
      await page.keyboard.press('Escape');
      await page.goBack();
      await expect(page).toHaveURL(/\/settings\/security$/);
      await expect(setup).toBeVisible();
    } finally {
      release();
    }
    await expect(setup.getByRole('region', {name: 'Save your backup codes'})).toBeVisible();
  });

  test('turned on, it lists ten backup codes to download, and Done shows it on with Turn off focused', async ({
    page,
    freshAccount,
  }) => {
    const {setup, state, turnOffButton, secret} = await startSetup(page, freshAccount.password);
    await setup.getByLabel('6-digit code', {exact: true}).fill(authenticatorCode(secret));
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const saved = setup.getByRole('region', {name: 'Save your backup codes'});
    await expect(saved.getByRole('heading', {name: 'Save your backup codes'})).toBeFocused();
    const codes = saved.getByRole('list', {name: 'Backup codes'}).getByRole('listitem');
    await expect(codes).toHaveCount(10);
    const backupCodes = await codes.allInnerTexts();
    await expectAccessible(page);
    const download = page.waitForEvent('download');
    await saved.getByRole('button', {name: 'Download', exact: true}).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('wisp-backup-codes.txt');
    expect(await readFile(await file.path(), 'utf8')).toBe(`${backupCodes.join('\n')}\n`);
    await saved.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(setup).toBeHidden();
    await expect(turnOffButton).toHaveText('Turn off');
    await expect(state).toContainText('Two-factorOnTurn off');
    await expect(turnOffButton).toBeFocused();
  });

  test('once it is on, login asks for a code from the app, refuses a wrong one and goes on to the page asked for', async ({
    page,
    freshAccount,
  }) => {
    const secret = await turnOnThroughApi(page, freshAccount.password);
    await page.setViewportSize({width: 1280, height: 800});
    await storeTheme(page, 'dark');
    await page.goto('/');
    await home(page).arrived();
    await settingsDialog(page).logOut();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await page.setViewportSize({width: 390, height: 800});
    await page.goto('/import');
    await expect(loginForm(page).email).toBeVisible();
    const historyEntry = () =>
      page.evaluate(() => (history.state as {__TSR_index: number}).__TSR_index);
    const entry = await historyEntry();
    await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
    const {code: twoFactorCode, codeHeading, back, email, password} = loginForm(page);
    const expectFormKept = async () => {
      await expect(loginForm(page).heading).toBeFocused();
      await expect(email).toHaveValue(freshAccount.email);
      await expect(password).toHaveValue(freshAccount.password);
    };
    for (const goBack of [() => back.click(), () => page.goBack()]) {
      await expect(codeHeading).toBeVisible();
      await expect(twoFactorCode).toBeFocused();
      await goBack();
      await expectFormKept();
      await loginForm(page).submit.click();
    }
    await expect(twoFactorCode).toBeFocused();
    await expect(twoFactorCode).toHaveAttribute('inputmode', 'numeric');
    await expect(twoFactorCode).toHaveAttribute('autocomplete', 'one-time-code');
    await expectTheme(page, 'dark');
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    await twoFactorCode.fill('000000');
    await loginForm(page).submit.click();
    await expectAskedAgain(
      twoFactorCode,
      "That code didn't work. Enter a new code from your authenticator app or an unused backup code.",
    );
    await twoFactorCode.clear();
    await twoFactorCode.fill(authenticatorCode(secret, 1));
    await loginForm(page).submit.click();
    await expect(
      addDataSheet(page).root.getByRole('heading', {name: 'Which bank is the file from?'}),
    ).toBeVisible();
    expect(await historyEntry()).toBe(entry);
  });

  test('turning it off takes a backup code saved during setup in place of the app, refuses a wrong password, and shows it off', async ({
    page,
    freshAccount,
  }) => {
    const {settings, setup, state, turnOn, turnOffButton, secret} = await startSetup(
      page,
      freshAccount.password,
    );
    await setup.getByLabel('6-digit code', {exact: true}).fill(authenticatorCode(secret));
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const codes = setup.getByRole('list', {name: 'Backup codes'}).getByRole('listitem');
    await expect(codes).toHaveCount(10);
    const savedCode = await codes.first().innerText();
    await setup.getByRole('button', {name: 'Done', exact: true}).click();
    await page.setViewportSize({width: 390, height: 800});
    await turnOffButton.click();
    const turnOff = page.getByRole('dialog', {name: 'Turn off two-factor authentication'});
    await turnOff.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const switchKind = turnOff.getByRole('button', {name: 'Use a backup code', exact: true});
    await switchKind.click({trial: true});
    const switchBefore = (await switchKind.boundingBox())!;
    await switchKind.click();
    const backupCode = turnOff.getByLabel('Backup code', {exact: true});
    await expect(backupCode).toBeFocused();
    const switchAfter = (await turnOff
      .getByRole('button', {name: 'Use your authenticator app', exact: true})
      .boundingBox())!;
    expect(switchAfter.y).toBeCloseTo(switchBefore.y, 0);
    await expectNoHorizontalOverflow(page);
    expect(await scrollsSideways(turnOff)).toBe(false);
    await backupCode.fill(savedCode);
    const turnOffPassword = turnOff.getByLabel('Current password', {exact: true});
    await turnOffPassword.fill('example-wrong-password');
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    await expectWrongPasswordOnce(turnOff);
    await turnOffPassword.fill(freshAccount.password);
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    await expect(turnOff).toBeHidden();
    await expect(settings).toBeVisible();
    await expect(state).toContainText('Two-factorOffTurn on');
    await expect(turnOn).toBeFocused();
  });
});
