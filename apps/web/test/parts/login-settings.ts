import {type Locator, type Page, expect} from '@playwright/test';

import {sidebar} from './sidebar';

export function loginSettings(page: Page) {
  const settings = page.getByRole('region', {name: 'Settings', exact: true});
  const section = settings
    .getByRole('navigation', {name: 'Settings sections'})
    .getByRole('link', {name: 'Login and security'});
  const devices = settings.getByRole('region', {name: 'Logged-in devices'}).getByRole('listitem');
  const thisDevice = devices.filter({hasText: 'This device'});
  const passwordForm = page.getByRole('dialog', {name: 'Change password', exact: true});
  const changePassword = settings.getByRole('button', {name: /^Password/});
  const twoFactor = settings.getByRole('button', {name: /^Two-factor/});
  const confirmPassword = passwordForm.getByRole('button', {name: 'Change password'});
  const confirm = (name: string) =>
    page.getByRole('alertdialog', {name: /^Log out /}).getByRole('button', {name, exact: true});
  const changeEmail = settings.getByRole('button', {name: /^Email /});
  const emailForm = page.getByRole('dialog', {name: 'Change email', exact: true});
  const newEmail = emailForm.getByRole('textbox', {name: 'New email'});
  const emailPassword = emailForm.getByRole('textbox', {name: 'Current password'});
  const sendLink = emailForm.getByRole('button', {name: 'Send confirmation link'});
  const waitingEmail = settings
    .getByRole('group')
    .filter({hasText: /Waiting for confirmation|Offline|Couldn't cancel/});
  return {
    email: changeEmail,
    changeEmail,
    emailForm,
    emailSent: emailForm.getByText('Confirmation link sent to'),
    newEmail,
    emailPassword,
    sendLink,
    waitingEmail,
    cancelChange: waitingEmail.getByRole('button'),
    async open() {
      await sidebar(page).settings.click();
      await section.click();
      await expect(page).toHaveURL(/\/settings\/login$/);
    },
    async requestEmailChange(address: string, password: string) {
      await page.goto('/settings/login');
      await changeEmail.click();
      await newEmail.fill(address);
      await emailPassword.fill(password);
      await sendLink.click();
    },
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
