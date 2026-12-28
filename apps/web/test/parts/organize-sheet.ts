import type {Locator, Page} from '@playwright/test';

import {transactionsMenu} from './bulk-editing';

const TITLES = /^(Categories|Tags|New tag|Edit tag|Merge into|Merge tag|Delete tag)$/;

export function organizeSheet(page: Page) {
  const root = page.getByRole('dialog', {name: TITLES});
  const step = (title: string) => page.getByRole('dialog', {name: title, exact: true});
  const button = (name: string | RegExp) => root.getByRole('button', {name, exact: true});
  const commit = root.locator('footer').getByRole('button');
  const openFrom = async (item: Locator, title: string) => {
    await transactionsMenu(page).open();
    await item.click();
    await step(title).waitFor();
  };
  return {
    root,
    step,
    close: button('Close'),
    back: button('Back'),
    openCategories: () => openFrom(transactionsMenu(page).categories, 'Categories'),
    openTags: () => openFrom(transactionsMenu(page).tags, 'Tags'),
    rows: root.getByRole('listitem'),
    group: (name: string) => root.getByRole('region', {name, exact: true}).getByRole('listitem'),
    row: (name: string) => root.getByRole('link', {name: new RegExp(`^${name} [\\d,]+ trans`)}),
    newTag: button('New tag'),
    edit: (name: string) => button(`Edit ${name}`),
    name: root.getByRole('textbox', {name: 'Name', exact: true}),
    color: (label: string) => root.getByRole('radio', {name: label, exact: true}),
    merge: button('Merge into another tag'),
    remove: root.locator('form ~ div').getByRole('button', {name: 'Delete tag', exact: true}),
    target: (name: string) => root.getByRole('option', {name, exact: true}),
    merged: root
      .getByRole('term')
      .getByText('After merging', {exact: true})
      .locator('xpath=following-sibling::dd'),
    commit,
    failure: root.getByRole('alert').filter({hasText: /./}),
  };
}
