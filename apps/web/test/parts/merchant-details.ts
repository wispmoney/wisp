import type {Locator, Page} from '@playwright/test';

export function merchantDetails(root: Locator) {
  const identity = root
    .getByRole('group')
    .filter({has: root.page().getByRole('heading', {level: 3})})
    .last();
  const facts = root.locator('[data-facts]');
  const overTime = root.getByRole('region', {name: 'Over time', exact: true});
  const transactions = root.getByRole('region', {name: 'Transactions', exact: true});
  const items = transactions.getByRole('list', {name: /^Transactions with /}).getByRole('listitem');
  return {
    root,
    kind: root.getByRole('heading', {name: 'Merchant', exact: true}),
    name: (name: string) => root.getByRole('heading', {name, exact: true}),
    identity,
    total: identity.getByRole('paragraph'),
    figure: identity.getByRole('paragraph').locator(':scope > *'),
    caption: identity.getByText(/^(Spent|Received|Refunded|Not in totals|No data)\b/),
    facts: facts.locator('dl').filter({visible: true}),
    factLabels: facts.getByRole('term'),
    factValues: facts.getByRole('definition'),
    foldNames: root.getByRole('button', {name: / names on your statements$/}),
    names: root.getByRole('list', {name: 'Names on your statements'}).getByRole('listitem'),
    overTime,
    interval: (name: 'Week' | 'Month' | 'Year') => overTime.getByRole('tab', {name}),
    chart: overTime.getByRole('slider'),
    bars: overTime.locator('[data-bar]'),
    reading: overTime.locator('[data-chart-reading] p'),
    showTransactions: overTime.getByRole('link', {name: /^Show transactions/}),
    openTable: overTime.getByRole('button', {name: /^(Week by week|Month by month|Year by year)$/}),
    table: root.getByRole('table'),
    transactions,
    all: transactions.getByRole('link', {name: /^All [\d,]+$/}),
    items,
    rows: items.getByRole('link'),
    ids: () =>
      items.evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.transactionId)),
    back: root.getByRole('button', {name: 'Back', exact: true}),
    close: root.getByRole('button', {name: 'Close', exact: true}),
  };
}

export const merchantPanel = (page: Page) => merchantDetails(page.locator('[data-layer]'));
