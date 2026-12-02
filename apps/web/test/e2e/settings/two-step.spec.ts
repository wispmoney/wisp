import {readFile} from 'node:fs/promises';

import {expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {authenticatorCode} from '../../utils/two-step';

test.describe('Settings: two-step login', () => {
  test('turns on with the password and a code from the app, saves the backup codes, then login asks for a code', async ({
    page,
    freshAccount,
    securitySettingsPage,
    homePage,
    loginPage,
  }) => {
    // The whole journey: password, setup, backup codes, log out, log in with a code, turn off.
    test.setTimeout(20_000);
    await securitySettingsPage.navigate();
    await expect(homePage.accountEmail).toHaveText(freshAccount.email);
    const row = page.getByTestId('two-step-button');
    await expect(row).toContainText('Off');
    await expectAccessible(page);

    await row.click();
    const setup = page.getByRole('dialog', {name: 'Turn on two-step login'});
    const password = setup.getByLabel('Your password', {exact: true});
    await password.fill('example-wrong-password');
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    await expect(setup.getByText('Invalid password.', {exact: true})).toBeVisible();
    await password.fill(freshAccount.password);
    await setup.getByRole('button', {name: 'Continue', exact: true}).click();
    await expect(
      setup.getByRole('img', {name: 'QR code for your authenticator app'}),
    ).toBeVisible();
    const key = setup.getByLabel("Can't scan it? Enter this key in the app", {exact: true});
    await expect(key).toHaveValue(/^[A-Z2-7]{32}$/);
    await expectAccessible(page);
    const secret = await key.inputValue();
    const code = setup.getByLabel('6-digit code', {exact: true});
    await code.fill('000000');
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();
    await expect(setup.getByText("That code didn't work. Enter a new one.")).toBeVisible();
    await code.fill(authenticatorCode(secret));
    await setup.getByRole('button', {name: 'Turn on', exact: true}).click();

    const saved = page.getByRole('dialog', {name: 'Save your backup codes'});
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
    await expect(saved).toBeHidden();
    await expect(row).toContainText('On');

    await homePage.logOut();
    await loginPage.expectToBeOnPage();
    await loginPage.login(freshAccount.email, freshAccount.password);
    const twoStepCode = page.getByLabel('Code from your authenticator app', {exact: true});
    await expect(twoStepCode).toBeFocused();
    await expectAccessible(page);
    await twoStepCode.fill('000000');
    await loginPage.submitButton.click();
    await expect(page.getByText("That code didn't work. Enter a new one.")).toBeVisible();
    await twoStepCode.fill(authenticatorCode(secret, 1));
    await loginPage.submitButton.click();
    await homePage.expectToBeOnPage();

    await securitySettingsPage.navigate();
    await row.click();
    const turnOff = page.getByRole('dialog', {name: 'Turn off two-step login'});
    await turnOff.getByLabel('Your password', {exact: true}).fill(freshAccount.password);
    await turnOff
      .getByLabel('Code from your authenticator app', {exact: true})
      .fill(backupCodes[0]);
    await turnOff.getByRole('button', {name: 'Turn off', exact: true}).click();
    await expect(turnOff).toBeHidden();
    await expect(page.getByText('Two-step login turned off.')).toBeVisible();
    await expect(row).toContainText('Off');
  });
});
