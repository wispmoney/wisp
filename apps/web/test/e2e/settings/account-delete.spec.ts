import {accountDeletion, expect, loginForm, sidebar, test} from '../../fixtures';
import {overSettings} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

test.describe('Account Settings: Delete account', () => {
  test('should delete the account after password confirmation', async ({
    page,
    freshAccount: {email, password},
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/settings/data');

    await accountDeletion(page).open.click();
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
    await accountDeletion(page).confirm.click();
    await expect(page.getByText('Please enter your password.')).toBeVisible();
    await expect(overSettings(page)).toBeVisible();
    expect(deleteRequests).toBe(0);

    await accountDeletion(page).password.fill('typed-then-cancelled');
    await deleteCancelButton.click();
    await accountDeletion(page).open.click();
    await expect(accountDeletion(page).password).toHaveValue('');
    await expect(page.getByText('Please enter your password.')).not.toBeVisible();

    await accountDeletion(page).password.fill('wrong-password');
    await accountDeletion(page).confirm.click();
    await expect(page.getByText('That password is wrong. Try again.')).toBeVisible();
    expect(await countAfterToasts(page, page.getByText('That password is wrong. Try again.'))).toBe(
      1,
    );

    await accountDeletion(page).password.fill(password);
    await accountDeletion(page).confirm.click();

    await expect(page.getByText('Account deleted.')).toBeVisible();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expect(sidebar(page).navigation).toBeHidden();

    await page.goto('/login');
    await loginForm(page).logIn(email, password);
    await expect(page.getByText('Invalid email or password.')).toBeVisible();
  });
});
