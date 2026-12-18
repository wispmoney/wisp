import type {Locator, Page} from '@playwright/test';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function transactionRow(scope: Page | Locator, title: string) {
  const page = 'mainFrame' in scope ? scope : scope.page();
  const select = page.getByRole('checkbox', {name: `Select ${title}`, exact: true});
  const root = scope.getByRole('listitem').filter({has: select});
  return {
    root,
    select,
    open: root.getByRole('button', {name: new RegExp(`^${escaped(title)} `)}),
  };
}
