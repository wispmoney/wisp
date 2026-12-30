import {accountDeletion, expect, loginForm, sidebar, test} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {readSavedData} from '../../utils/saved-data';
import {expectAskedAgain} from '../../utils/settings';
import {toasts} from '../../utils/toasts';

test.describe('Account Settings: Delete Wisp account', () => {
  test.use({viewport: {width: 393, height: 852}});

  test('asks for the password before deleting, and Close clears what was typed', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/settings/data');

    await accountDeletion(page).open.click();
    await expect(accountDeletion(page).dialog).toBeVisible();

    let deleteRequests = 0;
    page.on('request', (request) => {
      if (request.method() === 'DELETE' && request.url().endsWith('/accounts/me')) deleteRequests++;
    });
    await accountDeletion(page).confirm.click();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    await expect(accountDeletion(page).dialog).toBeVisible();
    expect(deleteRequests).toBe(0);

    await accountDeletion(page).password.fill('typed-then-cancelled');
    await accountDeletion(page).dialog.getByRole('button', {name: 'Close'}).click();
    await accountDeletion(page).open.click();
    await expect(accountDeletion(page).password).toHaveValue('');
    await expect(page.getByText('Enter your password.')).toBeHidden();
  });

  test('says once that a wrong password is wrong, then deletes the account with the right one, with its saved data, and it can no longer log in', async ({
    page,
    freshAccount: {email, password},
  }) => {
    await page.goto('/settings/data');
    await accountDeletion(page).open.click();
    await accountDeletion(page).password.fill('wrong-password');
    await accountDeletion(page).confirm.click();
    await expect(
      page.getByText('That password is wrong. Enter your current password.'),
    ).toBeVisible();
    await expectAskedAgain(
      accountDeletion(page).password,
      'That password is wrong. Enter your current password.',
    );

    await expect.poll(async () => JSON.stringify(await readSavedData(page))).toContain(email);
    await accountDeletion(page).password.fill(password);
    await accountDeletion(page).confirm.click();

    await expect(page.getByText('Account deleted.')).toBeVisible();
    expect(await readSavedData(page)).toBe(null);
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expect(sidebar(page).navigation).toBeHidden();

    await page.goto('/login');
    await loginForm(page).logIn(email, password);
    await expect(page.getByText('The email or password is wrong.')).toBeVisible();
  });

  test('a deletion that fails says so in the form, and shows it running when opened again', async ({
    page,
    freshAccount: {password},
  }) => {
    const release = await holdRequests(page, '**/accounts/me', {
      method: 'DELETE',
      then: (route) => fulfillError(route, 500),
    });
    await page.goto('/settings/data');
    const {open, dialog, password: field, confirm} = accountDeletion(page);
    await open.click();
    await field.fill(password);
    await confirm.click();
    try {
      await dialog.getByRole('button', {name: 'Close'}).last().click();
      await expect(dialog).toBeHidden();
      await open.click();
      await expect(dialog.getByRole('button', {name: 'Deleting Wisp account…'})).toBeDisabled();
    } finally {
      release();
    }
    const failure = "Couldn't delete your Wisp account. Try again.";
    await expect(toasts(page)).toHaveText(failure);
    await field.fill(password);
    await confirm.click();
    await expect(dialog.getByRole('alert').filter({hasText: /./})).toHaveText(failure);
    await expect(dialog.getByRole('button', {name: 'Try again'})).toBeEnabled();
    await expect(page).toHaveURL(/\/settings\/data/);
  });
});
