import {type Page, expect} from '@playwright/test';

import {addDataPage} from './add-data-page';

export function columnChanges(page: Page) {
  const {root} = addDataPage(page);
  const named = (label: string) => page.getByRole('button', {name: new RegExp(`^${label}, `)});
  const row = (label: string) => root.getByRole('listitem').filter({has: named(label)});
  const choice = (label: string) => row(label).getByRole('button');
  return {
    heading: root.getByRole('heading', {name: 'Change columns'}),
    open: root.getByRole('button', {name: 'Change columns'}),
    dates: root.getByRole('table', {name: 'Dates'}),
    list: root.getByRole('list').filter({has: page.getByRole('button', {name: /^Date order, /})}),
    row,
    choice,
    word: (direction: 'out' | 'in') =>
      root.getByRole('textbox', {name: `Word in the file for money ${direction}`}),
    problem: root.getByRole('alert'),
    show: root.getByRole('button', {name: 'Show transactions'}),
    async choose(label: string, option: string) {
      await choice(label).click();
      await page.getByRole('menuitemradio', {name: option, exact: true}).click();
      await expect(page.getByRole('menu')).toHaveCount(0);
    },
  };
}
