import type {Page} from '@playwright/test';

import {transactionsMenu} from './bulk-editing';
import {rowParts} from './transaction-row';

export function transactionList(page: Page) {
  const main = page.getByRole('main');
  const title = main.getByRole('heading', {level: 1, name: 'Transactions', exact: true});
  const row = page
    .getByRole('listitem')
    .filter({has: page.getByRole('checkbox', {name: /^Select /, includeHidden: true})});
  const rows = main.locator(row);
  const day = (label: string) => main.getByRole('region', {name: label, exact: true});
  const days = main.getByRole('region').filter({has: row});
  const totals = main.getByRole('region', {name: 'In this view', exact: true});
  const filters = main.getByRole('button', {name: /^Filters/});
  const search = page.getByRole('searchbox', {name: 'Search transactions'});
  const noMatches = main
    .getByRole('paragraph')
    .filter({has: page.locator('span', {hasText: /^No (matches for|transactions match)/})})
    .locator('xpath=..');
  return {
    title,
    header: title.locator('xpath=..'),
    toolbar: filters.locator('xpath=../..'),
    more: transactionsMenu(page).more,
    filters,
    rows,
    day,
    days,
    dayHeadings: days.getByRole('heading', {level: 2}),
    dayTotals: main.getByText(/^Day total \S/),
    dayLabel: (label: string) => day(label).getByRole('heading', {level: 2}).locator('xpath=..'),
    sorted: main.getByRole('list', {name: 'Transactions', exact: true}),
    loadFailure: main.locator('[data-list-end]').getByRole('alert'),
    totals,
    totalsFigures: totals.getByRole('listitem'),
    totalsCount: totals.getByText(/^[\d,]+\stransactions?( ·|$)/),
    summary: main.getByText(/^[\d,]+\stransactions?\s· (Spent|Received|Left over) /),
    missingAmounts: main.getByRole('link', {name: /in [A-Z]{3} totals$/}),
    waitingNote: main
      .locator('section')
      .filter({has: page.getByRole('heading', {level: 3, name: /will be categorized from/})}),
    categorize: page.getByRole('button', {name: 'Categorize', exact: true}),
    search,
    clearField: search.locator('xpath=..').getByRole('button', {name: 'Clear search'}),
    clearSearch: noMatches.getByRole('button', {name: 'Clear search', exact: true}),
    noMatches,
    chips: page.getByRole('group', {name: 'Filters in force'}).locator('[data-filter-chip]'),
    clearAll: main.getByRole('button', {name: 'Clear all', exact: true}),
    loadRows: async (count: number) => {
      for (let shown = 50; shown < count; shown += 50) {
        await rowParts(rows.nth(shown - 1)).open.focus();
        await rows.nth(shown).waitFor({state: 'attached'});
      }
    },
  };
}

export function sortMenu(page: Page) {
  const {more} = transactionList(page);
  const item = transactionsMenu(page).sort;
  const root = page.getByRole('dialog', {name: 'Sort by', exact: true});
  return {
    more,
    item,
    root,
    heading: root.getByRole('heading', {name: 'Sort by', exact: true, level: 2}),
    orders: root.locator('[aria-pressed]'),
    picked: root.getByRole('button', {pressed: true}),
    order: (name: string) => root.getByRole('button', {name, exact: true}),
    open: async () => {
      await more.click();
      await item.click();
      await root.waitFor();
    },
  };
}
