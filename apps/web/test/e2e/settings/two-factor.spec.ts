import type {Locator, Page} from '@playwright/test';
import {AUTH_ERROR_MESSAGES, type TwoFactorSetup} from '@wisp/contracts';
import {readFile} from 'node:fs/promises';

import {
  API_URL,
  addDataPage,
  expect,
  home,
  loginForm,
  loginSettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {MALFORMED_REQUEST, errorReply, holdRequests} from '../../utils/api-mocks';
import {recordCopies, refuseCopies} from '../../utils/clipboard';
import {
  animationsSettled,
  atLargeText,
  atTextSize,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {expectAskedAgain} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {
  authenticatorCode,
  endOpenSetup,
  enterAuthenticatorCode,
  expectOnlyDone,
  setupKey,
  turnOnThroughApi,
} from '../../utils/two-factor';

async function expectWrongPasswordOnce(form: Locator) {
  const message = 'That password is wrong. Enter your current password.';
  await expectAskedAgain(form.getByLabel('Current password', {exact: true}), message);
}

const scrollsSideways = (dialog: Locator) =>
  dialog.evaluate((element) => element.scrollWidth > element.clientWidth);

const overprinted = (parts: Locator) =>
  parts.evaluateAll((elements) => {
    const boxes = elements.map((element) => {
      const words = document.createRange();
      words.selectNodeContents(element);
      return {text: element.textContent, box: words.getBoundingClientRect()};
    });
    return boxes
      .filter(({box: a}, index) =>
        boxes.some(
          ({box: b}, other) =>
            other !== index &&
            a.left < b.right - 1 &&
            b.left < a.right - 1 &&
            a.top < b.bottom - 1 &&
            b.top < a.bottom - 1,
        ),
      )
      .map(({text}) => text);
  });

const linesOf = (parts: Locator) =>
  parts.evaluateAll((elements) =>
    elements.map((element) => {
      const words = document.createRange();
      words.selectNodeContents(element);
      return new Set([...words.getClientRects()].map(({top}) => Math.round(top))).size;
    }),
  );

type Watched = {__heights: number[]};

const watchHeights = (sheet: Locator) =>
  sheet.evaluate((element: HTMLElement) => {
    const heights: number[] = [];
    Object.assign(window, {__heights: heights});
    const look = () => {
      if (!element.isConnected) return;
      if (!heights.includes(element.offsetHeight)) heights.push(element.offsetHeight);
      requestAnimationFrame(look);
    };
    look();
  });
const heightsSeen = (page: Page) => page.evaluate(() => (window as unknown as Watched).__heights);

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

function securityParts(page: Page) {
  const settings = settingsDialog(page).root;
  return {
    settings,
    setup: page.getByRole('dialog', {name: 'Two-factor authentication', exact: true}),
    twoFactor: loginSettings(page).twoFactor,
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
    .getByRole('link', {name: 'Login and security'})
    .click();
  await parts.twoFactor.click();
  const field = parts.setup.getByLabel('Current password', {exact: true});
  await field.fill(password);
  const started = page.waitForResponse(
    (response) => response.url().endsWith('/auth/two-factor/setup') && response.ok(),
  );
  await field.press('Enter');
  const {secret} = (await (await started).json()) as TwoFactorSetup;
  return {...parts, secret};
}

test.describe('Settings: two-factor authentication', () => {
  test('Login and security shows it off, and turning it on asks for the password, reports a wrong one and a failed start, and holds the setup open while it starts', async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width: 320, height: 800});
    await storeTheme(page, 'dark');
    await page.goto('/');
    await page.getByRole('link', {name: 'Settings', exact: true}).filter({visible: true}).click();
    const {settings, setup, twoFactor} = securityParts(page);
    await settings
      .getByRole('navigation', {name: 'Settings sections'})
      .getByRole('link', {name: 'Login and security'})
      .click();
    await expect(page).toHaveURL(/\/settings\/login$/);
    await expectTheme(page, 'dark');
    await expect(twoFactor).toHaveAccessibleName('Two-factor authentication Off');
    await expectAccessible(page);

    await twoFactor.click();
    await expect(setup.getByLabel('Current password', {exact: true})).toBeFocused();
    const password = setup.getByLabel('Current password', {exact: true});
    await password.fill('example-wrong-password');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    await expectWrongPasswordOnce(setup);
    await password.fill(freshAccount.password);
    await errorReply(page, '**/auth/two-factor/setup');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    const setupFailure = "Couldn't start the setup. Try again.";
    await expect(setup.getByRole('alert').filter({hasText: /./})).toHaveText(setupFailure);
    expect(await countAfterToasts(page, page.getByText(setupFailure))).toBe(1);
    await page.unroute('**/auth/two-factor/setup');
    const releaseSetup = await holdRequests(page, '**/auth/two-factor/setup');
    await setup.getByRole('button', {name: 'Try again', exact: true}).click();
    try {
      await expect(settingsDialog(page).closeForm).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await expect(setup).toBeVisible();
    } finally {
      releaseSetup();
    }
    await expect(setup.getByRole('button', {name: 'Show QR code', exact: true})).toBeVisible();
  });

  test('setup shows a white-edged QR code on request and a key to copy, inside 320px, both side by side at 1280px, the key under the code at 150% text, and Escape closes it, with no key left by Forward', async ({
    page,
    freshAccount,
  }) => {
    const copies = await recordCopies(page);
    const {setup, secret, twoFactor} = await startSetup(page, freshAccount.password);
    const qrCode = setup.getByRole('img', {name: 'QR code for your authenticator app'});
    await expect(setup.getByRole('link', {name: 'Open authenticator app'})).toHaveAttribute(
      'href',
      /^otpauth:\/\/totp\//,
    );
    await expect(qrCode).toBeHidden();
    await setup.getByRole('button', {name: 'Show QR code', exact: true}).click();
    await expect(qrCode).toBeVisible();
    expect(await edgeColours(qrCode)).toEqual(Array(4).fill('rgb(255, 255, 255)'));
    const key = setupKey(setup);
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    expect(await scrollsSideways(setup)).toBe(false);
    await expect(key).toHaveText(secret);
    await setup.getByRole('button', {name: 'Hide QR code', exact: true}).click();
    await expect(qrCode).toBeHidden();
    await page.setViewportSize({width: 1280, height: 800});
    await expect(qrCode).toBeVisible();
    await expect(key).toBeVisible();
    const isBelowCode = async () => {
      const [code, words] = [await boxOf(qrCode), await boxOf(key)];
      return words.y >= code.y + code.height;
    };
    expect(await isBelowCode()).toBe(false);
    const label = await boxOf(setup.getByText('Or enter this key', {exact: true}));
    expect((await boxOf(key)).y - label.y - label.height).toBeLessThan(8);
    await atLargeText(page, async () => expect(await isBelowCode()).toBe(true));
    await page.setViewportSize({width: 320, height: 800});
    await setup.getByRole('button', {name: 'Copy key', exact: true}).click();
    await expect(setup.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    expect(await copies()).toEqual([secret]);
    await expect(
      setup.getByText('Enter the 6-digit code from your authenticator app.'),
    ).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(setup).toBeHidden();
    await expect(twoFactor).toBeFocused();
    await page.goForward();
    await expect(setup.getByLabel('Current password', {exact: true})).toHaveValue('');
    await expect(key).toHaveCount(0);
  });

  test('a wrong code is refused, a setup the server no longer knows starts again with a new key, a failed turn-on is reported once, and turning on holds the setup open until it ends', async ({
    page,
    freshAccount,
  }) => {
    const {setup, secret} = await startSetup(page, freshAccount.password);
    const code = setup.getByLabel('6-digit code', {exact: true});
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await code.fill('000000');
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expectAskedAgain(code, "That code didn't work. Enter a new one.");
    await code.clear();
    await code.fill(authenticatorCode(secret));
    await endOpenSetup(page.request, freshAccount.password);
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expect(setup.getByRole('alert').filter({hasText: /./})).toHaveText(
      'This setup has expired. Start again.',
    );
    await setup.getByRole('button', {name: 'Start again', exact: true}).click();
    const password = setup.getByLabel('Current password', {exact: true});
    await expect(password).toBeFocused();
    await expect(setup.getByRole('alert').filter({hasText: /./})).toHaveCount(0);
    await password.fill(freshAccount.password);
    await password.press('Enter');
    await expect(code).toHaveValue('');
    await expect(setupKey(setup)).not.toHaveText(secret);
    await enterAuthenticatorCode(setup);
    await errorReply(page, '**/auth/two-factor/enable', {status: 400, body: MALFORMED_REQUEST});
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const failure = "Couldn't turn it on. Try again.";
    await expect(setup.getByRole('alert').filter({hasText: /./})).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await page.unroute('**/auth/two-factor/enable');
    const release = await holdRequests(page, '**/auth/two-factor/enable');
    await setup.getByRole('button', {name: 'Try again', exact: true}).click();
    try {
      await expect(setup.getByRole('button', {name: 'Turning on…'})).toBeDisabled();
      await expect(settingsDialog(page).closeForm).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await page.goBack();
      await expect(page).toHaveURL(/\/settings\/login\?form=two-factor$/);
      await expect(setup).toBeVisible();
    } finally {
      release();
    }
    await expect(setup.getByRole('region', {name: 'Save your backup codes'})).toBeVisible();
  });

  test('turned on, it lists ten backup codes to download, and Done shows it on with its row focused', async ({
    page,
    freshAccount,
  }) => {
    const {setup, twoFactor} = await startSetup(page, freshAccount.password);
    await enterAuthenticatorCode(setup);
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
    const done = setup.getByRole('button', {name: 'Done', exact: true});
    await expect(done).toBeInViewport({ratio: 1});
    await done.click();
    await expect(setup).toBeHidden();
    await expect(twoFactor).toHaveAccessibleName('Two-factor authentication On');
    await expect(twoFactor).toBeFocused();
  });

  test('the key and the backup codes stay whole and readable with larger text', async ({
    page,
    freshAccount,
  }) => {
    const {setup, secret} = await startSetup(page, freshAccount.password);
    const heading = setup.getByRole('heading', {name: 'Add Wisp to your authenticator app'});
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS('outline-style', 'none');
    const key = setupKey(setup);
    for (const width of [1000, 1440])
      for (const percent of [125, 150]) {
        await page.setViewportSize({width, height: 900});
        await atTextSize(page, percent, async () => {
          await expect(key).toHaveText(secret);
          expect(await overprinted(key.locator('span')), `${width} px at ${percent}%`).toEqual([]);
          expect(await scrollsSideways(setup)).toBe(false);
        });
      }

    await enterAuthenticatorCode(setup);
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const codes = setup.getByRole('list', {name: 'Backup codes'}).getByRole('listitem');
    await expect(codes).toHaveCount(10);
    await page.setViewportSize({width: 320, height: 800});
    await atTextSize(page, 150, async () => {
      expect(await linesOf(codes)).toEqual(Array(10).fill(1));
      expect(await overprinted(codes)).toEqual([]);
      expect(await scrollsSideways(setup)).toBe(false);
    });
  });

  test('a key or backup codes the browser refuses to copy say so where they stand', async ({
    page,
    freshAccount,
  }) => {
    await refuseCopies(page);
    const {setup} = await startSetup(page, freshAccount.password);
    const said = setup.getByRole('alert').filter({hasText: /./});
    await setup.getByRole('button', {name: 'Copy key', exact: true}).click();
    await expect(said).toHaveText("Couldn't copy it.");
    await enterAuthenticatorCode(setup);
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await setup.getByRole('button', {name: 'Copy codes', exact: true}).click();
    await expect(said).toHaveText("Couldn't copy. Select the codes and copy them.");
  });

  for (const {title, address, submit, fill} of [
    {title: 'Export all data', address: '/settings/data?form=export-data', submit: 'Export'},
    {
      title: 'Delete Wisp account',
      address: '/settings/data?form=delete-account',
      submit: 'Delete Wisp account',
    },
    {
      title: 'Change password',
      address: '/settings/login?form=change-password',
      submit: 'Change password',
      fill: (form: Locator) =>
        form.getByLabel('New password', {exact: true}).fill('another-example-password'),
    },
    {
      title: 'Change email',
      address: '/settings/login?form=change-email',
      submit: 'Send confirmation link',
      fill: (form: Locator) => form.getByLabel('New email', {exact: true}).fill('new@example.com'),
    },
    {
      title: 'New access token',
      address: '/settings/integrations?form=new-token',
      submit: 'Create token',
      fill: (form: Locator) => form.getByLabel('Name', {exact: true}).fill('Example token'),
    },
  ])
    test(`${title} asks for the code once two-factor was turned on in another window`, async ({
      page,
      freshAccount,
    }) => {
      await page.goto(address);
      const form = page.getByRole('dialog', {name: title, exact: true});
      await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
      await fill?.(form);
      await turnOnThroughApi(page.request, freshAccount.password);
      await form.getByRole('button', {name: submit, exact: true}).click();
      const code = form.getByLabel('Code from your authenticator app', {exact: true});
      await expect(code).toBeFocused();
      await expect(code).toHaveAccessibleDescription(AUTH_ERROR_MESSAGES.two_factor_required);
    });

  for (const {step, reach, submit} of [
    {step: 'password', reach: () => Promise.resolve(), submit: 'Continue'},
    {
      step: 'code',
      reach: async (form: Locator) => {
        await form.getByRole('button', {name: 'Continue', exact: true}).click();
        await enterAuthenticatorCode(form);
      },
      submit: 'Turn on',
    },
  ])
    test(`turned on in another window, the ${step} step says so, and Done leads to Settings, which shows it as on even when the account can't be read again`, async ({
      page,
      freshAccount,
    }) => {
      await page.goto('/settings/login');
      const {twoFactor} = loginSettings(page);
      await twoFactor.click();
      const form = settingsDialog(page).form('Two-factor authentication');
      await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
      await reach(form);
      await turnOnThroughApi(page.request, freshAccount.password);
      await errorReply(page, `${API_URL}/accounts/me`, {method: 'GET'});
      const readAgain = page.waitForResponse(
        (reply) => reply.url() === `${API_URL}/accounts/me` && reply.status() === 500,
      );
      await form.getByRole('button', {name: submit, exact: true}).click();
      await expectOnlyDone(form);
      await readAgain;
      await form.getByRole('button', {name: 'Done', exact: true}).click();
      await expect(form).toBeHidden();
      await expect(twoFactor).toHaveAccessibleName('Two-factor authentication On');
    });

  test('once it is on, login asks for a code from the app, refuses a wrong one and goes on to the page asked for', async ({
    page,
    freshAccount,
  }) => {
    const secret = await turnOnThroughApi(page.request, freshAccount.password);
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
    await expectAskedAgain(twoFactorCode, "That code didn't work. Enter a new one.");
    await twoFactorCode.clear();
    await twoFactorCode.fill(authenticatorCode(secret, 1));
    await loginForm(page).submit.click();
    await expect(
      addDataPage(page).root.getByRole('heading', {name: 'Find your bank'}),
    ).toBeVisible();
    expect(await historyEntry()).toBe(entry);
  });

  test('turning it off takes a backup code saved during setup in place of the app, refuses a wrong password, stays open while it runs, and shows it off', async ({
    page,
    freshAccount,
  }) => {
    const {settings, setup, twoFactor} = await startSetup(page, freshAccount.password);
    await enterAuthenticatorCode(setup);
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const codes = setup.getByRole('list', {name: 'Backup codes'}).getByRole('listitem');
    await expect(codes).toHaveCount(10);
    const savedCode = await codes.first().innerText();
    await setup.getByRole('button', {name: 'Done', exact: true}).click();
    await page.setViewportSize({width: 390, height: 800});
    await twoFactor.click();
    const turnOff = page.getByRole('dialog', {name: 'Turn off two-factor authentication'});
    await turnOff.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const switchKind = turnOff.getByRole('button', {name: 'Use a backup code', exact: true});
    await animationsSettled(turnOff);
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
    const release = await holdRequests(page, '**/auth/two-factor/disable');
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    try {
      await expect(turnOff.getByRole('button', {name: 'Turning off…'})).toBeDisabled();
      await page.keyboard.press('Escape');
      await page.goBack();
      await expect(page).toHaveURL(/\?form=two-factor-off$/);
      await expect(turnOff).toBeVisible();
      await watchHeights(turnOff);
    } finally {
      release();
    }
    await expect(turnOff).toBeHidden();
    expect(await heightsSeen(page)).toHaveLength(1);
    await expect(settings).toBeVisible();
    await expect(twoFactor).toHaveAccessibleName('Two-factor authentication Off');
    await expect(twoFactor).toBeFocused();
  });
});
