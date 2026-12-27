import type {Page} from '@playwright/test';

import {API_URL, expect, securitySettings, settingsDialog, sidebar, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';

const PHONE = {width: 390, height: 844};
const DESKTOP = {width: 1280, height: 800};

async function openPasswordForm(page: Page) {
  await page.goto('/settings/security');
  await securitySettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  await expect(form).toBeVisible();
  return {form, current: form.getByLabel('Current password', {exact: true})};
}

test.beforeEach(async ({freshAccount: _account}) => {});

test('a form open in the address is empty after a reload, and after Back and Forward', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const {form, current} = await openPasswordForm(page);
  await expect(page).toHaveURL(/\/settings\/security\?form=change-password$/);
  await current.fill('example-password');

  await page.reload();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');

  await current.fill('example-password');
  await page.goBack();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await page.goForward();
  await expect(form).toBeVisible();
  await expect(current).toHaveValue('');
});

test('a form keeps what was typed as the window crosses 1000px, and Escape closes the form, then Settings', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('/help');
  await sidebar(page).settings.click();
  await settingsDialog(page).section('Security').click();
  await securitySettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  const current = form.getByLabel('Current password', {exact: true});
  await current.fill('example-password');
  await page.setViewportSize(PHONE);
  await expect(current).toHaveValue('example-password');
  await page.setViewportSize(DESKTOP);
  await expect(page.locator('html')).not.toHaveAttribute('data-dockless');
  await expect(current).toHaveValue('example-password');

  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(settingsDialog(page).title('Security')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/help$/);
});

for (const [name, viewport] of Object.entries({'a phone': PHONE, 'a computer': DESKTOP}))
  test(`on ${name}, nothing leaves the form while a token is created, and the token is gone after Back and Forward`, async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/help');
    await page.goto('/settings/integrations');
    await page.getByRole('button', {name: 'New token', exact: true}).click();
    const form = settingsDialog(page).form('New access token');
    await form.getByLabel('Name', {exact: true}).fill('Example integration');
    await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    const release = await holdRequests(page, `${API_URL}/personal-access-tokens`, {method: 'POST'});
    const token = form.getByLabel('Access token', {exact: true});
    try {
      await form.getByRole('button', {name: 'Create token', exact: true}).click();
      await expect(form.getByRole('button', {name: 'Creating…'})).toBeDisabled();
      await expect(settingsDialog(page).closeForm).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await page.mouse.click(5, 5);
      await page.goBack();
      await expect(page).toHaveURL(/\/settings\/integrations\?form=new-token$/);
      await expect(form).toBeVisible();
    } finally {
      release();
    }
    await expect(token).toHaveValue(/^wisp_pat_/);

    await page.goBack();
    await expect(form).toBeHidden();
    await expect(page.getByText('Example integration')).toBeVisible();
    await page.goForward();
    await expect(form).toBeVisible();
    await expect(token).toHaveCount(0);
    await expect(form.getByLabel('Name', {exact: true})).toHaveValue('');
  });
