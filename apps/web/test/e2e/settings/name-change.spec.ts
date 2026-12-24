import type {Page} from '@playwright/test';

import {expect, profileSettings, settingsDialog, test} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {countAfterToasts, swipeToastAway, toasts} from '../../utils/toasts';

const nameForm = (page: Page) => profileSettings(page).nameForm;
const title = (page: Page, name: string) =>
  settingsDialog(page).root.getByRole('heading', {name, exact: true});

test.describe('Name change on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('after a message is swiped away over Settings, Enter saves the name typed since', async ({
    page,
    browserName,
    freshAccount: _account,
  }) => {
    test.skip(browserName !== 'chromium', "needs Chromium's touch input");
    await rateLimited(page, '**/accounts/me', {method: 'PATCH', times: 1});
    await page.goto('/settings/profile');
    const {changeName, name, nameForm: form, nameInput, saveName} = profileSettings(page);
    await changeName.tap();
    await nameInput.fill('Example');
    await saveName.tap();
    await expect(toasts(page)).toContainText('Too many requests');
    const root = page.locator('html');
    await nameInput.tap();
    await expect(root).toHaveAttribute('data-typing');
    await toasts(page).getByRole('button', {name: 'Close'}).focus();
    await expect(root).not.toHaveAttribute('data-typing');
    await nameInput.tap();
    await swipeToastAway(page);
    await expect(form).toBeVisible();

    await nameInput.press('End');
    await page.keyboard.type(' Name');
    await page.keyboard.press('Enter');
    await expect(form).toBeHidden();
    await expect(name).toContainText('Example Name');
  });
});

test.describe('Account Settings: Name change', () => {
  test.beforeEach(async ({page, freshAccount}) => {
    await page.goto('/settings/profile');
    await expect(profileSettings(page).email).toContainText(freshAccount.email);
  });

  test('Change name opens inside Settings under Back and its title, Back leaves the name as it was, and a saved name persists after reload', async ({
    page,
    freshAccount,
  }) => {
    const oldName = freshAccount.name;
    const newName = `${oldName} Example`;
    const form = nameForm(page);

    await profileSettings(page).changeName.click();
    await expect(form).toBeVisible();
    await expect(title(page, 'Change name')).toBeVisible();
    await expect(form).toContainText('Shown across the app and used to greet you in emails.');
    await expect(profileSettings(page).changeName).toBeHidden();
    await expect(profileSettings(page).nameInput).toBeFocused();
    await page.keyboard.type(' Draft');
    await settingsDialog(page).root.getByRole('button', {name: 'Back to Profile'}).click();
    await expect(form).toBeHidden();
    await expect(title(page, 'Profile')).toBeVisible();
    await expect(profileSettings(page).name).toContainText(oldName);
    await expect(profileSettings(page).changeName).toBeFocused();

    await profileSettings(page).changeName.click();
    await expect(profileSettings(page).nameInput).toHaveValue(oldName);
    await expect(profileSettings(page).nameInput).toBeFocused();
    await page.keyboard.type(' Example');
    await expect(profileSettings(page).nameInput).toHaveValue(newName);
    await profileSettings(page).saveName.click();

    await expect(page.getByText('Name saved.')).toBeVisible();
    await expect(form).toBeHidden();
    await expect(profileSettings(page).name).toContainText(newName);

    await page.reload();
    await expect(profileSettings(page).name).toContainText(newName);
  });

  test('reports a rate-limited save once and keeps the form open, also while the message is closed by keyboard', async ({
    page,
  }) => {
    await rateLimited(page, '**/accounts/me', {method: 'PATCH'});
    await profileSettings(page).rename('Example Name');

    await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
    await expect(page.getByText('Saving name…')).toHaveCount(0);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);

    const {saveName} = profileSettings(page);
    const close = toasts(page).getByRole('button', {name: 'Close'});
    await saveName.focus();
    await page.keyboard.press('F6');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toasts(page)).toBeHidden();
    await expect(nameForm(page)).toBeVisible();
    await expect(saveName).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(close).toBeVisible();
    await saveName.focus();
    await page.keyboard.press('F6');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(toasts(page)).toBeHidden();
    await expect(saveName).toBeFocused();
  });

  test('reports a failed save once: inside the open form, keeping the edit, or as a toast once it has closed', async ({
    page,
  }) => {
    await errorReply(page, '**/accounts/me', {
      method: 'PATCH',
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await profileSettings(page).rename('Example Name');

    const form = nameForm(page);
    await expect(form.getByRole('alert')).toHaveText("Couldn't save your name. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
    await expect(profileSettings(page).nameInput).toHaveValue('Example Name');

    const release = await holdRequests(page, '**/accounts/me', {method: 'PATCH'});
    try {
      await profileSettings(page).saveName.click();
      await expect(form.getByRole('alert')).toHaveCount(0);
      await settingsDialog(page).root.getByRole('button', {name: 'Back to Profile'}).click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(
      toasts(page).filter({hasText: "Couldn't save your name. Try again."}),
    ).toBeVisible();
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
  });

  test('should show error for empty name', async ({page}) => {
    await profileSettings(page).rename('');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(nameForm(page)).toBeVisible();
  });

  test('should show error for whitespace-only name', async ({page}) => {
    await profileSettings(page).rename('   ');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(profileSettings(page).nameInput).toBeFocused();
  });

  test('should show error for name longer than 100 characters', async ({page}) => {
    await profileSettings(page).rename('a'.repeat(101));

    await expect(page.getByText('Use 100 characters or fewer.')).toBeVisible();
  });
});
