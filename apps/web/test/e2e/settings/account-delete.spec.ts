import {expect, test} from '../../fixtures';
import {overSettings} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

test.describe('Account Settings: Delete account', () => {
  test('should delete the account after password confirmation', async ({
    page,
    freshAccount: {email, password},
    accountSettingsPage,
    homePage,
    loginPage,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    await accountSettingsPage.navigateToYourData();

    await accountSettingsPage.deleteAccountButton.click();
    const deleteCancelButton = page.getByRole('button', {name: 'Cancel'});
    await expect(deleteCancelButton).toBeVisible();
    expect(
      await deleteCancelButton.evaluate(
        (element) => getComputedStyle(element.parentElement!).paddingBottom,
      ),
    ).toBe('16px');

    let deleteRequests = 0;
    page.on('request', (request) => {
      if (request.method() === 'DELETE' && request.url().endsWith('/accounts/me')) deleteRequests++;
    });
    await accountSettingsPage.deleteConfirmButton.click();
    await expect(accountSettingsPage.deleteMissingPasswordError).toBeVisible();
    await expect(overSettings(page)).toBeVisible();
    expect(deleteRequests).toBe(0);

    await accountSettingsPage.deletePasswordInput.fill('typed-then-cancelled');
    await deleteCancelButton.click();
    await accountSettingsPage.deleteAccountButton.click();
    await expect(accountSettingsPage.deletePasswordInput).toHaveValue('');
    await expect(accountSettingsPage.deleteMissingPasswordError).not.toBeVisible();

    await accountSettingsPage.deletePasswordInput.fill('wrong-password');
    await accountSettingsPage.deleteConfirmButton.click();
    await expect(accountSettingsPage.deleteInvalidPasswordError).toBeVisible();
    expect(await countAfterToasts(page, accountSettingsPage.deleteInvalidPasswordError)).toBe(1);

    await accountSettingsPage.deletePasswordInput.fill(password);
    await accountSettingsPage.deleteConfirmButton.click();

    await expect(page.getByText('Account deleted.')).toBeVisible();
    await loginPage.expectToBeOnPage();
    await expect(homePage.navigation).toBeHidden();

    await loginPage.navigate();
    await loginPage.login(email, password);
    await expect(loginPage.invalidCredentialsError).toBeVisible();
  });
});
