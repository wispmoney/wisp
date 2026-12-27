import type {Page} from '@playwright/test';

import {expect, profileSettings, settingsDialog, test} from '../../fixtures';
import {errorReply, fulfillError, holdRequests} from '../../utils/api-mocks';
import {countAfterToasts, swipeToastAway, toasts} from '../../utils/toasts';

const nameForm = (page: Page) => profileSettings(page).nameForm;
async function openWithMessage(page: Page) {
  const {changeName, nameForm: form, nameInput, saveName} = profileSettings(page);
  const release = await holdRequests(page, '**/accounts/me', {
    method: 'PATCH',
    then: (route) => fulfillError(route, 500),
  });
  try {
    await changeName.click();
    await nameInput.fill('Example');
    await saveName.click();
    await settingsDialog(page).closeForm.click();
    await expect(form).toBeHidden();
    await changeName.click();
    await expect(form).toBeVisible();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText("Couldn't save your name. Try again.");
  await expect(nameInput).toBeEnabled();
  await page.unroute('**/accounts/me');
}
const title = (page: Page, name: string) =>
  settingsDialog(page).root.getByRole('heading', {name, exact: true});

test.describe('Name change on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('after a message is swiped away over Settings, Enter saves the name typed since', async ({
    page,
    browserName,
    freshAccount,
  }) => {
    test.skip(browserName !== 'chromium', "needs Chromium's touch input");
    await page.goto('/settings/profile');
    const {name, nameForm: form, nameInput} = profileSettings(page);
    await openWithMessage(page);
    await nameInput.tap();
    await swipeToastAway(page);
    await expect(form).toBeVisible();

    await nameInput.press('End');
    await page.keyboard.type(' Name');
    await page.keyboard.press('Enter');
    await expect(form).toBeHidden();
    await expect(name).toContainText(`${freshAccount.name} Name`);
  });
});

test.describe('Account Settings: Name change', () => {
  test.beforeEach(async ({page, freshAccount}) => {
    await page.goto('/settings/profile');
    await expect(profileSettings(page).email).toContainText(freshAccount.email);
  });

  test('Change name opens under its title, Close leaves the name as it was, and a saved name persists after reload', async ({
    page,
    freshAccount,
  }) => {
    const oldName = freshAccount.name;
    const newName = `${oldName} Example`;
    const form = nameForm(page);

    await profileSettings(page).changeName.click();
    await expect(form).toBeVisible();
    await expect(form.getByRole('heading', {name: 'Change name', exact: true})).toBeVisible();
    await expect(form).toContainText('Shown across the app and used to greet you in emails.');
    await expect(profileSettings(page).changeName).toBeHidden();
    await expect(profileSettings(page).nameInput).toBeFocused();
    await page.keyboard.type(' Draft');
    await settingsDialog(page).closeForm.click();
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

  test('a message over the form closes by keyboard and leaves the form open, with the focus where it was', async ({
    page,
  }) => {
    await openWithMessage(page);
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

    await settingsDialog(page).closeForm.click();
    await openWithMessage(page);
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
    await expect(form.getByRole('alert').filter({hasText: /./})).toHaveText(
      "Couldn't save your name. Try again.",
    );
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
    await expect(profileSettings(page).nameInput).toHaveValue('Example Name');

    const release = await holdRequests(page, '**/accounts/me', {method: 'PATCH'});
    try {
      await profileSettings(page).saveName.click();
      await expect(form.getByRole('alert').filter({hasText: /./})).toHaveCount(0);
      await settingsDialog(page).closeForm.click();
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
