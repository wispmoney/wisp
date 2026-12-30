import type {Page} from '@playwright/test';

import {transactionsMenu} from './bulk-editing';

const TITLES = /^(Tags|New tag|Edit tag|Merge into|Merge tags|Delete tag)$/;

export function organizeSheet(page: Page) {
  const root = page.getByRole('dialog', {name: TITLES});
  const step = (title: string) => page.getByRole('dialog', {name: title, exact: true});
  const button = (name: string | RegExp) => root.getByRole('button', {name, exact: true});
  const commit = root.locator('footer').getByRole('button');
  const rows = root.getByRole('listitem').filter({has: page.locator('[data-tag-label]')});
  return {
    root,
    step,
    close: button('Close'),
    back: button('Back'),
    openTags: async () => {
      await transactionsMenu(page).open();
      await transactionsMenu(page).tags.click();
      await step('Tags').waitFor();
    },
    rows,
    firstRow: root.getByRole('listitem').first(),
    newTag: button('New tag'),
    edit: (name: string) =>
      rows
        .filter({has: page.locator('[data-tag-label]').getByText(name, {exact: true})})
        .getByRole('button'),
    transactions: root.getByRole('link', {name: /^See [\d,]+\stransactions?$/}),
    name: root.getByRole('textbox', {name: 'Name', exact: true}),
    color: (label: string) => root.getByRole('radio', {name: label, exact: true}),
    merge: button('Merge into another tag'),
    remove: root.locator('form ~ div').getByRole('button', {name: 'Delete tag', exact: true}),
    target: (name: string) => root.getByRole('option', {name, exact: true}),
    merged: root.getByRole('region', {name: 'After merging'}),
    commit,
    failure: root.getByRole('alert').filter({hasText: /./}),
  };
}
