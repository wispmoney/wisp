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
    async openConnect() {
      await sidebar(page).addData.click();
      await connect.or(bankList).waitFor();
      if (await connect.isVisible()) await connect.click();
      await bankList.waitFor();
      return root;
    },
  };
}
