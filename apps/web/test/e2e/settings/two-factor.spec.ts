import type {Locator} from '@playwright/test';
import {readFile} from 'node:fs/promises';

import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {expectNoHorizontalOverflow, expectTheme, storeTheme} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {authenticatorCode} from '../../utils/two-factor';

/** Whether anything in the dialog sticks out past its sides, which the page's own width check misses. */
const scrollsSideways = (dialog: Locator) =>
  dialog.evaluate((element) => element.scrollWidth > element.clientWidth);

/** The rendered colours 8 px inside the middle of each edge: inside a 4-module quiet zone at this size. */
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

test.describe('Settings: two-factor authentication', () => {
  test('turns on with the password and a code from the app, saves the backup codes, then login asks for a code', async ({
    page,
    freshAccount,
    securitySettingsPage,
    homePage,
    loginPage,
    browserName,
  }) => {
    // The whole journey: password, setup, backup codes, log out, log in with a code, turn off with a backup code.
    test.setTimeout(30_000);
    // Headless Chromium refuses clipboard writes without the permission; WebKit and Firefox allow them.
    if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-write']);
    await page.setViewportSize({width: 320, height: 800});
    await storeTheme(page, 'dark');
    // Opened from a page, so browser Back has a step that would close Settings.
    await page.goto('/');
    await page
      .getByTestId('app-phone-header')
      .getByRole('link', {name: 'Settings', exact: true})
      .click();
    const settings = settingsDialog(page);
    await settings
      .getByRole('navigation', {name: 'Settings sections'})
      .getByRole('link', {name: /^Security/})
      .click();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expectTheme(page, 'dark');
    const turnOn = settings.getByRole('button', {
      name: 'Turn on two-factor authentication',
      exact: true,
    });
    const turnOffButton = settings.getByRole('button', {
      name: 'Turn off two-factor authentication',
      exact: true,
    });
    const state = settings.locator('#setting-two-factor');
    await expect(state).toContainText('Two-factorOffTurn on');
    await expect(turnOn).toHaveText('Turn on');
    await expectAccessible(page);

    // Turning it on opens the setup inside Settings.
    await turnOn.click();
    const setup = settings.getByRole('region', {name: 'Two-factor setup'});
    await expect(setup.getByLabel('Current password', {exact: true})).toBeFocused();
    const password = setup.getByLabel('Current password', {exact: true});
    await password.fill('example-wrong-password');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    await expect(
      setup.getByText('That password is wrong. Try again.', {exact: true}),
    ).toBeVisible();
    expect(
      await countAfterToasts(
        page,
        page.getByText('That password is wrong. Try again.', {exact: true}),
      ),
    ).toBe(1);
    await password.fill(freshAccount.password);
    await page.route('**/auth/two-factor/setup', (route) => route.fulfill({status: 500}));
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    const setupFailure = "Couldn't start setting up two-factor authentication. Try again.";
    await expect(setup.getByRole('alert')).toHaveText(setupFailure);
    expect(await countAfterToasts(page, page.getByText(setupFailure))).toBe(1);
    await page.unroute('**/auth/two-factor/setup');
    // While the setup is asked for, it can't be left: a later retry's code would no longer match its secret.
    let releaseSetup!: () => void;
    const setupHeld = new Promise<void>((resolve) => (releaseSetup = resolve));
    await page.route('**/auth/two-factor/setup', async (route) => {
      await setupHeld;
      await route.fallback();
    });
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    try {
      await expect(settings.getByRole('button', {name: 'Back to Security'})).toBeDisabled();
      await expect(setup.getByRole('button', {name: 'Cancel', exact: true})).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(setup).toBeVisible();
    } finally {
      releaseSetup();
    }
    const qrCode = setup.getByRole('img', {name: 'QR code for your authenticator app'});
    // A phone can't scan its own screen: it gets a link that opens the app and the key, and the QR code on request.
    await expect(setup.getByRole('link', {name: 'Open authenticator app'})).toHaveAttribute(
      'href',
      /^otpauth:\/\/totp\//,
    );
    await expect(qrCode).toBeHidden();
    await setup.getByRole('button', {name: 'Show QR code', exact: true}).click();
    await expect(qrCode).toBeVisible();
    // Authenticator apps find the code by its white quiet zone, which must hold in dark mode too.
    expect(await edgeColours(qrCode)).toEqual(Array(4).fill('rgb(255, 255, 255)'));
    const key = setup.getByTestId('two-factor-secret');
    await expect(key).toHaveText(/^[A-Z2-7]{32}$/);
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    expect(await scrollsSideways(setup)).toBe(false);
    const secret = (await key.textContent())!;
    await setup.getByRole('button', {name: 'Hide QR code', exact: true}).click();
    await expect(qrCode).toBeHidden();
    // A wide window shows the code without asking, beside the key.
    await page.setViewportSize({width: 1280, height: 800});
    await expect(qrCode).toBeVisible();
    await expect(key).toBeVisible();
    await page.setViewportSize({width: 320, height: 800});
    await setup.getByRole('button', {name: 'Copy key', exact: true}).click();
    await expect(setup.getByRole('button', {name: 'Copied', exact: true})).toBeVisible();
    // Copying the key leaves the code untouched: no check runs until Turn on.
    await expect(
      setup.getByText('Enter the 6-digit code from your authenticator app.'),
    ).toHaveCount(0);
    const code = setup.getByLabel('6-digit code', {exact: true});
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await code.fill('000000');
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expect(setup.getByText("That code didn't work. Enter a new one.")).toBeVisible();
    await code.clear();
    await code.fill(authenticatorCode(secret));
    await page.route('**/auth/two-factor/enable', (route) => route.fulfill({status: 500}));
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    const failure = "Couldn't turn on two-factor authentication. Try again.";
    await expect(setup.getByRole('alert')).toHaveText(failure);
    expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
    await page.unroute('**/auth/two-factor/enable');
    // While turning on runs, the setup can't be left: its backup codes would never show.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/auth/two-factor/enable', async (route) => {
      await held;
      await route.fallback();
    });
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

    await page.setViewportSize({width: 1280, height: 800});
    await homePage.logOut();
    await loginPage.expectToBeOnPage();
    await page.setViewportSize({width: 390, height: 800});
    await loginPage.login(freshAccount.email, freshAccount.password);
    const twoFactorCode = page.getByLabel('Code from your authenticator app', {exact: true});
    await expect(twoFactorCode).toBeFocused();
    await expect(twoFactorCode).toHaveAttribute('inputmode', 'numeric');
    await expect(twoFactorCode).toHaveAttribute('autocomplete', 'one-time-code');
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    await twoFactorCode.fill('000000');
    await loginPage.submitButton.click();
    await expect(page.getByText("That code didn't work. Enter a new one.")).toBeVisible();
    await twoFactorCode.clear();
    await twoFactorCode.fill(authenticatorCode(secret, 1));
    await loginPage.submitButton.click();
    await homePage.expectToBeOnPage();

    await securitySettingsPage.navigate();
    // Turning it off asks for the password and a code in a confirmation over Settings.
    await turnOffButton.click();
    const turnOff = overSettings(page).and(
      page.getByRole('dialog', {name: 'Turn off two-factor authentication'}),
    );
    await turnOff.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const switchKind = turnOff.getByRole('button', {name: 'Use a backup code', exact: true});
    // Wait for the sheet to finish opening before measuring.
    await switchKind.click({trial: true});
    const switchBefore = (await switchKind.boundingBox())!;
    await switchKind.click();
    const backupCode = turnOff.getByLabel('Backup code', {exact: true});
    await expect(backupCode).toBeFocused();
    // The field keeps its height, so the switch stays under the finger.
    const switchAfter = (await turnOff
      .getByRole('button', {name: 'Use your authenticator app', exact: true})
      .boundingBox())!;
    expect(switchAfter.y).toBeCloseTo(switchBefore.y, 0);
    await expectNoHorizontalOverflow(page);
    expect(await scrollsSideways(turnOff)).toBe(false);
    await backupCode.fill(backupCodes[0]);
    const turnOffPassword = turnOff.getByLabel('Current password', {exact: true});
    await turnOffPassword.fill('example-wrong-password');
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    const wrongPassword = 'That password is wrong. Try again.';
    await expect(turnOff.getByText(wrongPassword, {exact: true})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(wrongPassword, {exact: true}))).toBe(1);
    await turnOffPassword.fill(freshAccount.password);
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    await expect(turnOff).toBeHidden();
    await expect(settings).toBeVisible();
    await expect(state).toContainText('Two-factorOffTurn on');
    await expect(turnOn).toBeFocused();
  });
});
