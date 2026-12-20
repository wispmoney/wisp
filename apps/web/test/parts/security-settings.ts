import type {Locator, Page} from '@playwright/test';

export function securitySettings(page: Page) {
  const dialog = page.getByRole('dialog', {name: 'Settings'});
  const devices = dialog.getByRole('region', {name: 'Logged-in devices'}).getByRole('listitem');
  const thisDevice = devices.filter({hasText: 'This device'});
  const passwordForm = dialog.getByRole('region', {name: 'Change password'});
  const changePassword = dialog.getByRole('button', {name: 'Change password'}).first();
  const confirmPassword = passwordForm.getByRole('button', {name: 'Change password'});
  const confirm = (name: string) =>
    page.getByRole('dialog', {name: /^Log out /}).getByRole('button', {name, exact: true});
  return {
    devices,
    thisDevice,
    otherDevices: devices.filter({hasNotText: 'This device'}),
    logOutOthers: dialog.getByRole('button', {name: 'Log out other devices'}),
    confirmLogOutOthers: confirm('Log out others'),
    passwordForm,
    changePassword,
    currentPassword: passwordForm.getByRole('textbox', {name: 'Current password'}),
    newPassword: passwordForm.getByRole('textbox', {name: 'New password'}),
    confirmPassword,
    async logOutDevice(device: Locator) {
      await device.getByRole('button', {name: /^Log out /}).click();
      await confirm('Log out').click();
    },
    async changePasswordTo(current: string, next: string) {
      await changePassword.click();
      await passwordForm.getByRole('textbox', {name: 'Current password'}).fill(current);
      await passwordForm.getByRole('textbox', {name: 'New password'}).fill(next);
      await confirmPassword.click();
    },
  };
}
