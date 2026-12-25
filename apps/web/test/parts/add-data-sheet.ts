import type {Page} from '@playwright/test';

import {sidebar} from './sidebar';

export function addDataSheet(page: Page) {
  const root = page
    .getByRole('dialog')
    .filter({has: page.getByRole('button', {name: 'Close', exact: true})});
  const connect = root.getByRole('button', {name: /^Connect a bank/});
  const bankList = root.getByRole('heading', {name: 'Connect a bank'});
  return {
    root,
    scroller: root.locator('[data-popup-body][role="group"], [data-popup-body] > [role="group"]'),
    country: root.getByRole('button', {name: /Change$/}),
    search: root.getByRole('combobox', {name: /^Search \d/}),
    options: root.getByRole('option'),
    option: (name: string) => root.getByRole('option', {name}),
    back: root.getByRole('button', {name: 'Back'}),
    close: root.getByRole('button', {name: 'Close'}),
    openConnect: async () => {
      await sidebar(page).addData.click();
      await connect.or(bankList).waitFor();
      if (await connect.isVisible()) await connect.click();
      await bankList.waitFor();
      return root;
    },
  };
}
