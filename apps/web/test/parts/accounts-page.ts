import type {Locator, Page} from '@playwright/test';

const startingWith = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const BALANCE_NOTE =
  /( (more|less) than on |^(More|Less) than on |^Same as on |^No data after |^No balance known for )/;
const MONEY_ALONE = /^\P{L}*\p{Sc}[\d,.]+$/u;

const STEP = /^(Account|Name|Bank|Balance today)$/;

export function accountsPage(page: Page) {
  const main = page.getByRole('main');
  const panel = page
    .getByRole('complementary', {name: 'Account details'})
    .or(page.getByRole('dialog', {name: STEP}));
  const total = main.getByRole('region', {name: 'Total balance', includeHidden: true});
  const mix = main.getByRole('region', {name: 'Where your money is'});
  const banks = main
    .getByRole('region')
    .filter({hasNot: page.getByRole('heading', {name: 'Where your money is'})});
  const hiddenList = main.getByRole('list', {name: 'Hidden accounts'});
  const removal = page.getByRole('alertdialog', {name: /^(Remove|Delete) .+\?$/});
  return {
    main,
    bank: (name: string) => main.getByRole('region', {name, exact: true}),
    account: (name: string) => banks.or(hiddenList).getByRole('button', {name: startingWith(name)}),
    accounts: banks.getByRole('listitem').getByRole('button'),
    banks,
    mix,
    mixRows: mix.getByRole('listitem').getByRole('button'),
    mixBars: mix.locator('[data-share-bar]'),
    importHistory: main.getByRole('button', {name: /^Import history/}),
    attention: page.getByRole('button', {name: /^\d+\sbanks? needs? attention$/}),
    loading: main.getByRole('status', {name: 'Loading accounts'}),
    hiddenAccounts: main.getByRole('button', {name: /^Hidden accounts\s· \d+$/}),
    hiddenList,
    total,
    totalFigure: total.getByRole('paragraph').filter({hasText: MONEY_ALONE}),
    readLabel: (scope: Locator) =>
      scope.getByText(/^(Total balance|Balance)( on \d.*)?$/).and(page.locator(':not(button *)')),
    balanceNote: (scope: Locator) => scope.getByRole('paragraph').filter({hasText: BALANCE_NOTE}),
    balanceLine: (scope: Locator) =>
      scope.getByRole('slider', {name: /^(Total balance|Balance) at the end of each /}),
    balanceRange: (scope: Locator) => scope.getByRole('tablist', {name: 'Balance range'}),
    transactionsOf: (scope: Locator) => scope.getByRole('link', {name: /^Transactions, /}),
    openTable: (scope: Locator) =>
      scope.getByRole('button', {name: /^(Day by day|Month by month)$/}),
    balanceTable: page.getByRole('table', {name: /^(Total balance|Balance) at the end of each /}),
    panel,
    panelName: (name: string) => panel.getByRole('heading', {level: 3, name, exact: true}),
    panelBalance: panel
      .getByRole('heading', {level: 3})
      .first()
      .locator('xpath=following-sibling::p[2]'),
    edit: (label: 'Name' | 'Bank' | 'Balance') =>
      panel.getByRole('button', {name: new RegExp(`^${label}`)}),
    accountName: panel.getByRole('textbox', {name: 'Account name'}),
    balanceToday: panel.getByRole('textbox', {name: /^Balance of .+ today/}),
    findBank: panel.getByRole('combobox', {name: 'Search or type a bank'}),
    back: panel.getByRole('button', {name: 'Back', exact: true}),
    property: (label: string) =>
      panel
        .getByRole('term')
        .getByText(label, {exact: true})
        .locator('xpath=following-sibling::dd'),
    hideSwitch: panel.getByRole('switch', {name: 'Hide from lists'}),
    closePanel: panel.getByRole('button', {name: 'Close', exact: true}).first(),
    removeBank: (bankName: string) => panel.getByRole('button', {name: `Remove ${bankName}`}),
    removal,
    removalChoice: (choice: 'Keep accounts and history' | 'Delete everything') =>
      removal.getByRole('radio', {name: new RegExp(`^${choice}`)}),
    typedDelete: removal.getByRole('textbox', {name: 'Type DELETE to confirm'}),
    confirmRemoval: removal.getByRole('button', {
      name: /^(Remove connection|Delete everything|Removing…|Deleting…|Try again)$/,
    }),
  };
}
