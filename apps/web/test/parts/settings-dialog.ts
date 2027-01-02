import type {Page} from '@playwright/test';

import {sidebar} from './sidebar';

const PLACES =
  /^(Home|Transactions|Trends|Upcoming|Accounts|Settings|Help|Privacy notice|Terms|Stats)$/;

export function settingsDialog(page: Page) {
  const root = page.getByRole('region', {name: 'Settings', exact: true});
  const list = root.getByRole('navigation', {name: 'Settings sections'});
  const logOutButton = root.getByRole('button', {name: 'Log out', exact: true});
  const exported = root.getByRole('region', {name: 'Export', exact: true});
  return {
    root,
    list,
    section: (name: string) => list.getByRole('link', {name}),
    title: (name: string) => root.getByRole('heading', {name, exact: true}),
    close: page.getByRole('button', {name: PLACES}),
    form: (title: string) => page.getByRole('dialog', {name: title, exact: true}),
    closeForm: page.getByRole('dialog').getByRole('button', {name: 'Close', exact: true}).first(),
    logOutButton,
    mainCurrency: root.getByRole('button', {name: /^Main currency /}),
    exportState: exported.getByRole('status'),
    exportWords: (words: string | RegExp) => exported.getByText(words).filter({visible: true}),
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
