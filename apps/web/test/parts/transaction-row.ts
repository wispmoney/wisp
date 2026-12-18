import type {Locator, Page} from '@playwright/test';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function rowParts(root: Locator) {
  const open = root.getByRole('button').filter({hasNot: root.page().getByRole('checkbox')});
  const line = open.getByRole('paragraph').nth(1);
  return {
    root,
    select: root.getByRole('checkbox'),
    open,
    line,
    account: open.getByRole('paragraph').nth(2),
    amount: open.locator('.numeric').first(),
    leftOut: open.getByText(/^(Left out|Hidden account)$/),
    waiting: line.getByText(/Waiting$/),
    tile: root.locator('[aria-hidden="true"]').first(),
    categoryMark: line.locator('[aria-hidden="true"]').first(),
  };
}

export function transactionRow(scope: Page | Locator, title: string) {
  const page = 'mainFrame' in scope ? scope : scope.page();
  const select = page.getByRole('checkbox', {name: `Select ${title}`, exact: true});
  const root = scope.getByRole('listitem').filter({has: select});
  return {
    ...rowParts(root),
    select,
    open: root.getByRole('button', {name: new RegExp(`^${escaped(title)} `)}),
  };
}
