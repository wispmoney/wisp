import type {Page} from '@playwright/test';

export function transactionList(page: Page) {
  const main = page.getByRole('main');
  const title = main.getByRole('heading', {level: 1, name: 'Transactions', exact: true});
  const day = (label: string) => main.getByRole('region', {name: label, exact: true});
  const totals = page.getByRole('group', {name: 'Totals', exact: true});
  const header = title.locator('xpath=..');
  return {
    title,
    header,
    phoneHeader: header.locator('xpath=ancestor::header[1]'),
    rows: main.getByRole('listitem').filter({has: page.getByRole('checkbox', {name: /^Select /})}),
    day,
    dayHeadings: main.getByRole('region').getByRole('heading', {level: 2}),
    dayTotals: main.getByRole('paragraph').filter({hasText: /^Day total /}),
    dayLabel: (label: string) => day(label).getByRole('heading', {level: 2}).locator('xpath=..'),
    sorted: main.getByRole('list', {name: 'Transactions', exact: true}),
    loadMore: main.getByRole('button', {name: 'Load more', exact: true}),
    totals,
    totalsFigures: totals.getByRole('definition'),
    missingAmounts: totals.getByRole('link', {name: /included in [A-Z]{3} totals$/}),
    waitingNote: main.getByRole('note'),
    categorize: page.getByRole('button', {name: 'Categorize', exact: true}),
    search: page.getByRole('searchbox', {name: 'Search transactions'}),
    noMatches: main
      .getByRole('heading', {name: 'No matching transactions', exact: true})
      .locator('xpath=../../..'),
    chips: page.getByRole('list', {name: 'Filters in force'}).locator('li[title]'),
  };
}
