import type {Page} from '@playwright/test';

const startingWith = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

export function accountsPage(page: Page) {
  const main = page.getByRole('main');
  const panel = page
    .getByRole('complementary', {name: 'Account details'})
    .or(
      page
        .getByRole('dialog')
        .filter({has: page.getByText("The account's balance, details, transactions and imports")}),
    );
  return {
    main,
    bank: (name: string) => main.getByRole('region', {name, exact: true}),
    account: (name: string) => main.getByRole('button', {name: startingWith(name)}),
    accounts: main.getByRole('region').getByRole('listitem').getByRole('button'),
    total: main.getByRole('region', {name: 'Total balance'}),
    panel,
    closePanel: panel.getByRole('button', {name: 'Close account'}),
    removeBank: (bankName: string) => panel.getByRole('button', {name: `Remove ${bankName}`}),
  };
}
