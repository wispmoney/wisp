import {type Locator, type Page, expect} from '@playwright/test';

import {toasts} from '../utils/toasts';

const STEPS = /^(Change category|Review changes|Add a tag|In totals)$/;

export function bulkEditing(page: Page) {
  const bar = page.getByRole('group', {name: 'Selected transactions'});
  const sheet = page.getByRole('dialog', {name: STEPS});
  const save = sheet.locator('footer').getByRole('button');
  return {
    bar,
    count: bar.getByRole('status').filter({hasText: /selected$/}),
    cancel: bar.getByRole('button', {name: 'Cancel selection'}),
    all: bar.getByRole('button', {name: /^All [\d,]+$/}),
    clear: bar.getByRole('button', {name: 'Clear', exact: true}),
    category: bar.getByRole('button', {name: 'Category', exact: true}),
    tag: bar.getByRole('button', {name: 'Tag', exact: true}),
    totals: bar.getByRole('button', {name: /^(Leave out|Count again)$/}),
    state: bar.getByRole('button', {name: /^(Saving…|Checking…|Couldn't confirm|Offline)/}),
    checkAgain: bar.getByRole('button', {name: "Couldn't confirm · Check again"}),
    start: async () => {
      const {open, select} = transactionsMenu(page);
      await open();
      await select.click();
      await bar.waitFor();
    },
    sheet,
    save,
    closeSheet: async () => {
      await sheet.getByRole('button', {name: 'Close', exact: true}).click();
      await sheet.waitFor({state: 'detached'});
    },
    option: (name: string) => sheet.getByRole('option', {name, exact: true}),
    similar: sheet.getByRole('switch', {name: 'Include similar transactions'}),
    similarRows: sheet.getByRole('list', {name: 'Similar transactions'}).getByRole('listitem'),
    chooseCategory: async (name: string) => {
      await bar.getByRole('button', {name: 'Category', exact: true}).click();
      await sheet.getByRole('option', {name, exact: true}).click();
    },
    chooseTag: async (name: string) => {
      await bar.getByRole('button', {name: 'Tag', exact: true}).click();
      await sheet.getByRole('option', {name, exact: true}).click();
    },
  };
}

export function transactionsMenu(page: Page) {
  const menu = page
    .getByRole('dialog', {name: 'Transactions'})
    .or(page.getByRole('menu', {name: 'Transactions'}));
  const more = page.getByRole('main').getByRole('button', {name: 'More', exact: true});
  const item = (name: string) =>
    menu.getByRole('button', {name}).or(menu.getByRole('menuitem', {name}));
  return {
    menu,
    more,
    open: () => more.click(),
    chooseByKeyboard: async (choice: Locator) => {
      await more.focus();
      await page.keyboard.press('Enter');
      await menu.waitFor();
      const key = (await menu.getAttribute('role')) === 'menu' ? 'ArrowDown' : 'Tab';
      await expect(async () => {
        await page.keyboard.press(key);
        await expect(choice).toBeFocused({timeout: 100});
      }).toPass({intervals: [0]});
      await page.keyboard.press('Enter');
    },
    sort: item('Sort by'),
    select: item('Select transactions'),
    exportView: item('Export this view'),
    undo: item('Undo last bulk edit'),
  };
}

export function notice(page: Page) {
  const root = toasts(page);
  return {
    root,
    undo: root.getByRole('button', {name: 'Undo', exact: true}),
    undoLast: root.getByRole('button', {name: 'Undo last bulk edit', exact: true}),
    tryAgain: root.getByRole('button', {name: 'Try again', exact: true}),
    close: root.getByRole('button', {name: 'Close', exact: true}),
  };
}

export const messages = (page: Page): Locator => page.getByRole('alert').or(toasts(page));
