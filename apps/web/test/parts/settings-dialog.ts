import type {Page} from '@playwright/test';

import {sidebar} from './sidebar';

export function settingsDialog(page: Page) {
  const root = page.getByRole('dialog', {name: 'Settings'});
  const logOutButton = root.getByRole('button', {name: 'Log out', exact: true});
  return {
    root,
    section: (name: string) =>
      root.getByRole('navigation', {name: 'Settings sections'}).getByRole('link', {name}),
    close: root.getByRole('button', {name: 'Close Settings'}),
    logOutButton,
    async open() {
      await sidebar(page).settings.click();
      await root.waitFor();
    },
    async logOut() {
      if (!(await root.isVisible())) await sidebar(page).settings.click();
      await logOutButton.click();
    },
  };
}
