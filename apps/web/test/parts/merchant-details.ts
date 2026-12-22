import type {Locator, Page} from '@playwright/test';

export function merchantDetails(root: Locator) {
  const header = root.locator('header').first();
  const overTime = root.getByRole('region', {name: 'Spending over time'});
  const statementNames = root.getByRole('region', {name: 'Names on your statements'});
  const transactions = root.getByRole('region', {name: 'Transactions'});
  return {
    root,
    kind: header.getByText('Merchant', {exact: true}),
    name: (name: string) => root.getByRole('heading', {name, exact: true}),
    total: header.getByRole('paragraph').nth(1),
    caption: header.getByRole('paragraph').nth(2),
    facts: root.getByRole('term').locator('..'),
    factLabels: root.getByRole('term'),
    factValues: root.getByRole('definition'),
    statementNames,
    foldNames: statementNames.getByRole('button', {name: / names on your statements$/}),
    names: statementNames.getByRole('listitem'),
    overTime,
    interval: overTime.getByRole('radiogroup', {name: 'Group spending by'}),
    readout: overTime
      .getByRole('heading', {name: 'Over time', exact: true})
      .locator('xpath=following-sibling::div[1]/p'),
    transactions,
    transactionCount: transactions.getByRole('heading', {level: 3}),
    items: transactions.getByRole('list').getByRole('listitem'),
    rows: transactions.getByRole('list').getByRole('listitem').getByRole('link'),
    loadMore: transactions.getByRole('button', {name: 'Load more'}),
    openInTransactions: transactions.getByRole('link', {name: 'Open in Transactions'}),
    back: root.getByRole('button', {name: /^Back to /}),
    close: root.getByRole('button', {name: 'Close merchant'}),
  };
}

export function merchantPanel(page: Page) {
  return merchantDetails(
    page
      .getByRole('complementary', {name: /^Merchants?$/})
      .or(page.getByRole('dialog', {name: /^Merchants?$/})),
  );
}
