import type {Locator, Page} from '@playwright/test';

const startingWith = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const BALANCE_NOTE = /( since |^So far today|^On \d|^No data after |^No balance known for )/;

export function accountsPage(page: Page) {
  const main = page.getByRole('main');
  const panel = page
    .getByRole('complementary', {name: 'Account details'})
    .or(
      page
        .getByRole('dialog')
        .filter({has: page.getByText("The account's balance, details, transactions and imports")}),
    );
  const total = main.getByRole('region', {name: 'Total balance'});
  const removal = page.getByRole('dialog', {name: /^Remove .+\?$/});
  return {
    main,
    bank: (name: string) => main.getByRole('region', {name, exact: true}),
    account: (name: string) => main.getByRole('button', {name: startingWith(name)}),
    accounts: main.getByRole('region').getByRole('listitem').getByRole('button'),
    attention: page.getByRole('button', {name: /^\d+ banks? needs? attention$/}),
    showHidden: main.getByRole('button', {name: /^Show \d+ hidden$/}),
    total,
    totalFigure: total
      .getByRole('paragraph')
      .filter({hasText: /\d/})
      .filter({hasNotText: BALANCE_NOTE}),
    balanceNote: (scope: Locator) => scope.getByRole('paragraph').filter({hasText: BALANCE_NOTE}),
    balanceLine: (scope: Locator) =>
      scope.getByRole('img', {name: /^(Total balance|Balance) at each /}),
    balanceRange: (scope: Locator) => scope.getByRole('radiogroup', {name: 'Balance range'}),
    panel,
    panelBalance: panel.locator('header').getByRole('paragraph').nth(1),
    property: (label: string) =>
      panel
        .locator('div')
        .filter({has: page.getByRole('term').getByText(label, {exact: true})})
        .last(),
    hideSwitch: panel.getByRole('switch', {name: 'Hide from lists and totals'}),
    closePanel: panel.getByRole('button', {name: 'Close account'}),
    removeBank: (bankName: string) => panel.getByRole('button', {name: `Remove ${bankName}`}),
    removal,
    removalChoice: (choice: 'Keep accounts and history' | 'Delete everything') =>
      removal.getByRole('radio', {name: new RegExp(`^${choice}`)}),
    confirmRemoval: removal.getByRole('button', {
      name: /^(Remove connection|Delete permanently|Removing…)$/,
    }),
  };
}
