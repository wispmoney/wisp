import type {Locator, Page} from '@playwright/test';

export function securitySettings(page: Page) {
  const settings = page.getByRole('region', {name: 'Settings', exact: true});
  const devices = settings.getByRole('region', {name: 'Logged-in devices'}).getByRole('listitem');
  const thisDevice = devices.filter({hasText: 'This device'});
  const passwordForm = page.getByRole('dialog', {name: 'Change password', exact: true});
  const changePassword = settings.getByRole('button', {name: /^Password/});
  const twoFactor = settings.getByRole('button', {name: /^Two-factor/});
  const confirmPassword = passwordForm.getByRole('button', {name: 'Change password'});
  const confirm = (name: string) =>
    page
      .getByRole('alertdialog', {name: /^Log out /})
      .getByRole('button', {name, exact: true});
  return {
    devices,
    thisDevice,
    otherDevices: devices.filter({hasNotText: 'This device'}),
    logOutOthers: settings.getByRole('button', {name: 'Log out other devices'}),
    confirmLogOutOthers: confirm('Log out others'),
    passwordForm,
    changePassword,
    twoFactor,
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
