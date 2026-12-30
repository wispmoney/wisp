import type {Page} from '@playwright/test';

export function categorizeWalk(page: Page) {
  const root = page.getByRole('dialog', {name: 'Categorize', exact: true});
  const header = root
    .getByRole('group')
    .filter({has: page.getByRole('heading', {level: 3})})
    .last();
  const categories = root.getByRole('listbox', {name: 'Find category', exact: true});
  const suggested = root.getByRole('group', {name: 'Suggested categories', exact: true});
  return {
    root,
    left: root.getByText(/^[\d,]+\stransactions? left$/),
    header,
    merchant: (name: string) => header.getByRole('heading', {name, exact: true}),
    amount: header.getByText(/^[-+].*\d$/),
    payments: header.getByRole('button', {name: /^[\d,]+\spayments?$/}),
    payment: (name: string | RegExp) => root.getByRole('checkbox', {name}),
    alreadyIn: (category: string) =>
      root.getByRole('group', {name: `Already in ${category}`, exact: true}),
    slimBar: root.locator('[data-slim-bar]'),
    suggested,
    onTop: (name: string | RegExp) =>
      root
        .getByRole('group', {name: /^(Suggested categories|Category)$/})
        .getByRole('button', {name}),
    allCategories: root.getByRole('button', {name: 'All categories'}),
    categories,
    category: (name: string) => categories.getByRole('option', {name, exact: true}),
    search: root.getByRole('combobox', {name: 'Find category'}),
    roomAtSearch: (from: number) =>
      root.locator('label').evaluate((field, from) => {
        const [box, pinned] = [field, field.closest('[data-search-list] > div')!].map((part) =>
          part.getBoundingClientRect(),
        );
        return {above: box.top - from, below: pinned.bottom - box.bottom};
      }, from),
    whereItWent: root.getByRole('list', {name: 'What went where'}),
    close: root.getByRole('button', {name: 'Close', exact: true}),
    previous: root.getByRole('button', {name: 'Previous'}),
    next: root.getByRole('button', {name: 'Next', exact: true}),
    skip: root.getByRole('button', {name: 'Skip for now'}),
    finish: root.getByRole('button', {name: 'Back to Transactions'}),
  };
}
