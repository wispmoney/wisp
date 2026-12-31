import type {Page} from '@playwright/test';

import {addDataPage} from './add-data-page';

export function columnCheck(page: Page) {
  const {root} = addDataPage(page);
  const list = root.getByRole('list', {
    name: /transactions? in your file, as (it|they) would be imported\.$/,
  });
  const lines = list.getByRole('listitem');
  return {
    heading: root.getByRole('heading', {name: 'Check the columns'}),
    list,
    rows: lines.filter({hasNotText: / more$/}),
    leftOut: lines.filter({hasText: / more$/}),
    dates: root.getByRole('table', {name: 'Dates'}),
    totals: root.getByRole('group', {name: 'Totals'}),
    dateQuestion: {
      group: root.getByRole('radiogroup', {name: /^Is .* or .*\?$/}),
      april: root.getByRole('radio', {name: '3 April 2026'}),
      march: root.getByRole('radio', {name: '4 March 2026'}),
    },
    endCheck: root.getByRole('note', {name: 'End of file check'}),
    howRead: root.getByRole('button', {name: 'How this file is read'}),
    fact: (label: string) =>
      root
        .getByRole('term')
        .filter({hasText: new RegExp(`^${label}$`)})
        .locator('..')
        .getByRole('definition'),
    bank: root.getByRole('button', {name: /^Bank /}),
    bankName: root.getByRole('textbox', {name: 'Bank name'}),
    currency: root.getByRole('button', {name: /^Currency /}),
    failure: root.getByRole('alert').filter({hasText: /./}),
    confirm: root.getByRole('button', {name: 'Looks right'}),
    async chooseBank(name: string) {
      await this.bank.click();
      await page.getByRole('menuitemradio', {name, exact: true}).click();
    },
    async openCurrencies() {
      await this.currency.click();
      const picker = page.getByRole('dialog', {name: 'Currency'});
      return {
        picker,
        search: picker.getByRole('combobox', {name: 'Search by code or name'}),
        option: (name: string) => picker.getByRole('option', {name}),
      };
    },
  };
}
