import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

import {expect, profileSettings, settingsDialog, test} from '../../fixtures';
import {countAfterToasts} from '../../utils/toasts';

const nameForm = (page: Page) =>
  settingsDialog(page).root.getByRole('region', {name: 'Change name'});

test.describe('Account Settings: Name change', () => {
  test.beforeEach(async ({page, freshAccount}) => {
    await page.goto('/settings/profile');
    await expect(profileSettings(page).email).toContainText(freshAccount.email);
  });

  test('Change name opens inside Settings under Back and its title, Back leaves the name as it was, and a saved name persists after reload', async ({
    page,
  }) => {
    const oldName = (await profileSettings(page).name.textContent())!;
    const newName = `${oldName} Example`;
    const form = nameForm(page);
    const title = settingsDialog(page).root.locator('header h2');

    await profileSettings(page).changeName.click();
    await expect(form).toBeVisible();
    await expect(title).toHaveText('Change name');
    await expect(form).toContainText('Shown across the app and used to greet you in emails.');
    await expect(profileSettings(page).changeName).toBeHidden();
    await expect(profileSettings(page).nameInput).toBeFocused();
    await page.keyboard.type(' Draft');
    await settingsDialog(page).root.getByRole('button', {name: 'Back to Profile'}).click();
    await expect(form).toBeHidden();
    await expect(title).toHaveText('Profile');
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

  test('reports a rate-limited save once and keeps the form open', async ({page}) => {
    await page.route('**/accounts/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({status: 429, json: {retryAfterSeconds: 30}})
        : route.fallback(),
    );
    await profileSettings(page).rename('Example Name');

    await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
    await expect(page.getByText('Saving name…')).toHaveCount(0);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(1);
    await expect(nameForm(page)).toBeVisible();
  });

  test('reports a failed save once: inside the open form, keeping the edit, or as a toast once it has closed', async ({
    page,
  }) => {
    let hold: Promise<void> | null = null;
    let release!: () => void;
    await page.route('**/accounts/me', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await hold;
      return route.fulfill({status: 500, json: {message: 'Internal server error'}});
    });
    await profileSettings(page).rename('Example Name');

    const form = nameForm(page);
    await expect(form.getByRole('alert')).toHaveText("Couldn't save your name. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't save your name. Try again.")),
    ).toBe(1);
    await expect(profileSettings(page).nameInput).toHaveValue('Example Name');

    hold = new Promise<void>((resolve) => (release = resolve));
    try {
      await profileSettings(page).saveName.click();
      await expect(form.getByRole('alert')).toHaveCount(0);
      await settingsDialog(page).root.getByRole('button', {name: 'Back to Profile'}).click();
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

  test('should show error for empty name', async ({page}) => {
    await profileSettings(page).rename('');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(nameForm(page)).toBeVisible();
  });

  test('should show error for whitespace-only name', async ({page}) => {
    await profileSettings(page).rename('   ');
    await expect(page.getByText('Please enter your name.')).toBeVisible();
    await expect(page.getByTestId('name-input')).toBeFocused();
  });

  test('should show error for name longer than 100 characters', async ({page}) => {
    const longName = faker.string.alphanumeric(101);
    await profileSettings(page).rename(longName);

    await expect(page.getByText('Use 100 characters or fewer.')).toBeVisible();
  });
});
