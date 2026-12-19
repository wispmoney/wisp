import type {Page} from '@playwright/test';

export function profileSettings(page: Page) {
  const dialog = page.getByRole('dialog', {name: 'Settings'});
  const changeName = dialog.getByRole('button', {name: 'Change name'});
  const changeEmail = dialog.getByRole('button', {name: 'Change email'});
  const valueOf = (button: string) =>
    dialog.getByRole('definition').filter({has: page.getByRole('button', {name: button})});
  const nameForm = dialog.getByRole('region', {name: 'Change name'});
  const nameInput = nameForm.getByRole('textbox', {name: 'Name', exact: true});
  const saveName = nameForm.getByRole('button', {name: 'Save'});
  const emailForm = dialog.getByRole('region', {name: 'Change email'});
  const newEmail = emailForm.getByRole('textbox', {name: 'New email'});
  const currentPassword = emailForm.getByRole('textbox', {name: 'Current password'});
  const sendLink = emailForm.getByRole('button', {name: 'Send verification link'});
  const timeZone = dialog.getByRole('combobox', {name: 'Time zone'});
  return {
    name: valueOf('Change name'),
    email: valueOf('Change email'),
    changeName,
    changeEmail,
    nameForm,
    nameInput,
    saveName,
    emailForm,
    emailSent: emailForm.getByText('We sent a verification link to'),
    newEmail,
    currentPassword,
    sendLink,
    timeZone,
    async rename(value: string) {
      await changeName.click();
      await nameInput.fill(value);
      await saveName.click();
    },
    async requestEmailChange(address: string, password: string) {
      await page.goto('/settings/profile');
      await changeEmail.click();
      await newEmail.fill(address);
      await currentPassword.fill(password);
      await sendLink.click();
    },
    async chooseTimeZone(search: string, label: string) {
      await timeZone.click();
      const picker = page.getByRole('dialog', {name: 'Time zone'});
      await picker.getByRole('searchbox', {name: 'Search time zones'}).fill(search);
      await picker.getByRole('button', {name: label}).click();
    },
  };
}
