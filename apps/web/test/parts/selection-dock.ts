import type {Page} from '@playwright/test';

export function selectionDock(page: Page) {
  const root = page.getByRole('toolbar', {name: 'Selected transactions'});
  return {
    root,
    summary: page
      .getByRole('status')
      .filter({visible: true, hasText: /\bselected\b|^Select transactions$/}),
    category: root.getByRole('button', {name: 'Category', exact: true}),
    tag: root.getByRole('button', {name: 'Tag', exact: true}),
    clear: root.getByRole('button', {name: 'Clear the selection'}),
    done: page.getByRole('button', {name: 'Done', exact: true}),
  };
}
