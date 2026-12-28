import type {Page} from '@playwright/test';

export function accountDeletion(page: Page) {
  const dialog = page.getByRole('dialog', {name: 'Delete Wisp account'});
  return {
    open: page
      .getByRole('region', {name: 'Settings', exact: true})
      .getByRole('button', {name: 'Delete Wisp account'}),
    dialog,
    password: dialog.getByRole('textbox', {name: 'Current password'}),
    confirm: dialog.getByRole('button', {name: 'Delete Wisp account'}),
  };
}
