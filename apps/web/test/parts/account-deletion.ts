import type {Page} from '@playwright/test';

export function accountDeletion(page: Page) {
  const dialog = page.getByRole('dialog', {name: 'Delete account'});
  return {
    open: page
      .getByRole('dialog', {name: 'Settings'})
      .getByRole('button', {name: 'Delete account'}),
    dialog,
    password: dialog.getByRole('textbox', {name: 'Current password'}),
    confirm: dialog.getByRole('button', {name: 'Delete account'}),
  };
}
