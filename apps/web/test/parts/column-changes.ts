import type {Page} from '@playwright/test';

import {addDataPage} from './add-data-page';

export function columnChanges(page: Page) {
  const {root} = addDataPage(page);
  const choice = (label: string) =>
    root.getByRole('listitem').getByRole('button', {name: new RegExp(`^${label}, `)});
  return {
    heading: root.getByRole('heading', {name: 'Change columns'}),
    open: root.getByRole('button', {name: 'Change columns'}),
    dates: root.getByRole('table', {name: 'Dates'}),
    choice,
    word: (direction: 'out' | 'in') =>
      root.getByRole('textbox', {name: `Word in the file for money ${direction}`}),
    problem: root.getByRole('alert'),
    show: root.getByRole('button', {name: 'Show transactions'}),
    async choose(label: string, option: string) {
      await choice(label).click();
      await page.getByRole('menuitemradio', {name: option, exact: true}).click();
    },
  };
}
