import type {Page} from '@playwright/test';

import {sidebar} from './sidebar';

export function addDataPage(page: Page) {
  const root = page.getByRole('group', {name: 'Add data', exact: true});
  const heading = (name: string) => root.getByRole('heading', {name, exact: true, level: 1});
  return {
    root,
    heading,
    showing: (title: string) =>
      root.filter({has: page.getByRole('heading', {name: title, exact: true, level: 1})}),
    alert: root.getByRole('alert').filter({hasText: /./}),
    start: heading('Add data'),
    setup: heading('Your accounts in one place'),
    skip: root.getByRole('button', {name: 'Skip for now', exact: true}),
    async setupArrived() {
      await page.waitForURL('/add-data');
      await heading('Your accounts in one place').waitFor();
    },
    noBankSync: heading("Bank sync isn't available yet"),
    connect: root.getByRole('button', {name: /^Connect a bank/}),
    importStatements: root.getByRole('button', {name: /^Import statements/}),
    goesOn: root.getByRole('button', {name: /^Continue: /}),
    back: root.getByRole('button', {name: 'Back', exact: true}),
    close: root.getByRole('button', {name: 'Close', exact: true}),
    bankSearch: root.getByRole('combobox', {name: 'Search all banks'}),
    async leave() {
      const close = root.getByRole('button', {name: 'Close', exact: true});
      await ((await close.isVisible())
        ? close.click()
        : root.locator('header').getByRole('button').first().click());
      await root.waitFor({state: 'hidden'});
    },
    async openConnect() {
      await sidebar(page).addData.click();
      await root.getByRole('button', {name: /^Connect a bank/}).click();
      await heading('Find your bank').waitFor();
      return root;
    },
  };
}
