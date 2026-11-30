import {faker} from '@faker-js/faker';

import {expect, test} from '../../fixtures';
import {countAfterToasts} from '../../utils/toasts';

test.describe('Account Settings: Name change', () => {
  // A fresh account per test, so renaming never touches the seeded accounts other specs use.
  test.beforeEach(async ({freshAccount, accountSettingsPage, homePage}) => {
    await accountSettingsPage.navigate();
    await expect(homePage.accountEmail).toHaveText(freshAccount.email);
  });

  test('Edit name opens with the cursor after the name, and the edited name persists after reload', async ({
    page,
    accountSettingsPage,
    homePage,
  }) => {
    const oldName = (await homePage.accountName.textContent())!;
    const newName = `${oldName} Example`;
    await accountSettingsPage.editNameButton.click();
    await expect(
      page.getByRole('dialog', {
        name: 'Edit name',
        description: 'Shown across the app and used to greet you in emails.',
      }),
    ).toBeVisible();
    await expect(accountSettingsPage.nameInput).toBeFocused();
    await page.keyboard.type(' Example');
    await expect(accountSettingsPage.nameInput).toHaveValue(newName);
    await accountSettingsPage.saveNameButton.click();

    await expect(page.getByText('Name saved.')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(homePage.accountName).toHaveText(newName);

    await page.reload();
    await expect(homePage.accountName).toHaveText(newName);
  });

  test('reports a rate-limited save once and keeps the dialog open', async ({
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
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('reports a failed save once: inside the open dialog, keeping the edit, or as a toast once it has closed', async ({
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

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toHaveText("Couldn't save your name. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
    // The progress toast closes; the failure shows only in the dialog.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
    await expect(accountSettingsPage.nameInput).toHaveValue('Example Name');

    hold = new Promise<void>((resolve) => (release = resolve));
    try {
      await accountSettingsPage.saveNameButton.click();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      release();
    }
    await expect(page.getByText("Couldn't save your name. Try again.")).toBeVisible();
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
  });

  test('should show error for empty name', async ({page, accountSettingsPage}) => {
    await accountSettingsPage.changeName('');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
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
