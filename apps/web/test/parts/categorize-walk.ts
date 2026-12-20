import type {Page} from '@playwright/test';

export function categorizeWalk(page: Page) {
  const root = page.getByRole('dialog', {name: 'Categorize', exact: true});
  const card = root
    .getByRole('region')
    .filter({hasNot: page.getByRole('heading', {name: 'All done', exact: true})})
    .first();
  const categories = root.getByRole('group', {name: 'Categories', exact: true});
  return {
    root,
    progress: root.getByRole('banner').getByText(/^\d[\d,]* of \d[\d,]*$/),
    card,
    description: card.getByRole('paragraph').last(),
    categories,
    suggested: categories.getByRole('list', {name: 'Suggested', exact: true}),
    search: root.getByRole('searchbox', {name: 'Search categories'}),
    question: (name: string | RegExp) => root.getByRole('region', {name}),
    done: root.getByRole('region', {name: 'All done', exact: true}),
    close: root.getByRole('button', {name: 'Close Categorize'}),
    previous: root.getByRole('button', {name: 'Previous', exact: true}),
    next: root.getByRole('button', {name: 'Next', exact: true}),
    skip: root.getByRole('button', {name: 'Skip for now'}),
  };
}
