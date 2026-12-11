import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const nameForm = (page: Page) => settingsDialog(page).getByRole('region', {name: 'Edit name'});

test.describe('Account Settings: Name change', () => {
  // A fresh account per test, so renaming never touches the seeded accounts other specs use.
  test.beforeEach(async ({freshAccount, accountSettingsPage, homePage}) => {
    await accountSettingsPage.navigate();
    await expect(homePage.accountEmail).toHaveText(freshAccount.email);
  });

  test('Edit name opens inside Settings under Back and its breadcrumb, Back leaves the name as it was, and a saved name persists after reload', async ({
    page,
    accountSettingsPage,
    homePage,
  }) => {
    const oldName = (await homePage.accountName.textContent())!;
    const newName = `${oldName} Example`;
    const form = nameForm(page);
    const title = settingsDialog(page).locator('header h2');

    await accountSettingsPage.editNameButton.click();
    await expect(form).toBeVisible();
    // The form's title takes the section's place in the header, after Back.
    await expect(title).toHaveText('Edit name');
    // Cancel, then the main action, on the right.
    const cancel = form.getByRole('button', {name: 'Cancel', exact: true});
    const save = accountSettingsPage.saveNameButton;
    expect((await cancel.boundingBox())!.x).toBeLessThan((await save.boundingBox())!.x);
    expect((await save.boundingBox())!.x + (await save.boundingBox())!.width).toBeCloseTo(
      (await form.boundingBox())!.x + (await form.boundingBox())!.width,
      0,
    );
    await expect(form).toContainText('Shown across the app and used to greet you in emails.');
    await expect(accountSettingsPage.editNameButton).toBeHidden();
    await expect(accountSettingsPage.nameInput).toBeFocused();
    await page.keyboard.type(' Draft');
    await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
    await expect(form).toBeHidden();
    await expect(title).toHaveText('Profile');
    await expect(homePage.accountName).toHaveText(oldName);
    await expect(accountSettingsPage.editNameButton).toBeFocused();

    await accountSettingsPage.editNameButton.click();
    await expect(accountSettingsPage.nameInput).toHaveValue(oldName);
    await expect(accountSettingsPage.nameInput).toBeFocused();
    await page.keyboard.type(' Example');
    await expect(accountSettingsPage.nameInput).toHaveValue(newName);
    await accountSettingsPage.saveNameButton.click();

    await expect(page.getByText('Name saved.')).toBeVisible();
    await expect(form).toBeHidden();
    await expect(homePage.accountName).toHaveText(newName);

    await page.reload();
    await expect(homePage.accountName).toHaveText(newName);
  });

  test('reports a rate-limited save once and keeps the form open', async ({
    page,
    accountSettingsPage,
  }) => {
    await page.route('**/accounts/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({status: 429, json: {retryAfterSeconds: 30}})
        : route.fallback(),
    );
    await accountSettingsPage.changeName('Example Name');

    await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
    await expect(nameForm(page)).toBeVisible();
  });

  test('reports a failed save once: inside the open form, keeping the edit, or as a toast once it has closed', async ({
    page,
    accountSettingsPage,
  }) => {
    let hold: Promise<void> | null = null;
    let release!: () => void;
    await page.route('**/accounts/me', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await hold;
      return route.fulfill({status: 500, json: {message: 'Internal server error'}});
    });
    await accountSettingsPage.changeName('Example Name');

    const form = nameForm(page);
    await expect(form.getByRole('alert')).toHaveText("Couldn't save your name. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
    await expect(accountSettingsPage.nameInput).toHaveValue('Example Name');

    hold = new Promise<void>((resolve) => (release = resolve));
    try {
      await accountSettingsPage.saveNameButton.click();
      await expect(form.getByRole('alert')).toHaveCount(0);
      await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(
      page.locator('[data-sonner-toast]').filter({hasText: "Couldn't save your name. Try again."}),
    ).toBeVisible();
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
  });

  test('should show error for empty name', async ({page, accountSettingsPage}) => {
    await accountSettingsPage.changeName('');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(nameForm(page)).toBeVisible();
  });

  test('should show error for whitespace-only name', async ({page, accountSettingsPage}) => {
    await accountSettingsPage.changeName('   ');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(page.getByTestId('name-input')).toBeFocused();
  });

  test('should show error for name longer than 255 characters', async ({
    page,
    accountSettingsPage,
  }) => {
    const longName = faker.string.alphanumeric(256);
    await accountSettingsPage.changeName(longName);

    await expect(page.getByText('Name must be less than 256 characters.')).toBeVisible();
  });
});
