import type {Page} from '@playwright/test';
import type {
  BankConnection,
  BankConnectionAspsp,
  BankLogo,
  ReportingCurrencyUpdateRequest,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {format, subDays} from 'date-fns';

import {shortDate} from '../../../src/features/banking/utils/account-freshness';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  addDataPage,
  expect,
  home,
  sidebar,
  test,
  transactionList,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {loseDollarRate} from '../../utils/accounts';
import {
  bankProvider,
  fulfillError,
  fulfillJson,
  holdRequests,
  loseConnection,
  mockApi,
  mockBankRefresh,
  rateLimited,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {expectLogoPlate} from '../../utils/bank-connections';
import {
  animationsSettled,
  atDoubleText,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  heightsOf,
  pageScroller,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {coloursIn} from '../../utils/pixels';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {countAfterToasts} from '../../utils/toasts';

const BANK = 'Example Bank';
const LOGO_URL = 'https://enablebanking.com/brands/NL/Example-Bank/';
const ING_LOGO_URL = 'https://enablebanking.com/brands/NL/ING/';
const MONOCHROME_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect x="8" y="8" width="144" height="24" fill="#000"/></svg>';
const DAY = 24 * 60 * 60_000;
const day = (daysAgo: number) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');
const shortDay = (daysAgo: number) => shortDate(day(daysAgo));

const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  maskedIdentifier: 'NL** **** **** 1234',
  balance: '1234.56',
};
const savings: TestBankAccountInput = {
  name: 'Example Savings',
  cashAccountType: 'SVGS',
  maskedIdentifier: 'NL** **** **** 5678',
  balance: '100.44',
};

async function mockBankLogos(page: Page, banks: BankConnectionAspsp[]) {
  await mockApi<BankConnectionAspsp[]>(page, `${API_URL}/bank-connections/aspsps`, banks);
  await bankProvider(page, 'https://enablebanking.com/brands/NL/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: {'Access-Control-Allow-Origin': '*'},
      body: MONOCHROME_LOGO_SVG,
    }),
  );
}

async function patchAccount(page: Page, connectionId: string, accountId: string, body: object) {
  const response = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${accountId}`,
    {data: body satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(response.ok()).toBe(true);
}

test.use({serviceWorkers: 'block'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

async function dailySpending(page: Page, bankData: BankData) {
  await mockBankRefresh(page);
  await mockBankLogos(page, [{name: BANK, country: 'NL', logoUrl: LOGO_URL}]);
  await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: LOGO_URL});
  const {bankAccounts} = await bankData({
    bankName: BANK,
    syncedAt: new Date(Date.now() - 35 * DAY).toISOString(),
    accounts: [
      {
        alias: 'Daily spending',
        cashAccountType: 'CACC',
        balance: '123.45',
        transactionsFetchedThrough: day(35),
        transactions: [40, 70, 100].map((daysAgo) => ({
          amount: '-12.50',
          bookingDate: day(daysAgo),
          description: 'Provider purchase',
        })),
      },
    ],
  });
  return bankAccounts[0].id;
}

test('lists accounts by bank with the total, since when a bank had no updates, and the bank’s logo on its plate in both themes', async ({
  page,
  bankData,
}) => {
  await dailySpending(page, bankData);

  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  await expect(accounts.totalFigure).toHaveText('€123.45');
  const region = accounts.bank(BANK);
  const row = region.getByRole('button', {name: /^Daily spending/});
  await expect(row).toContainText('Current account');
  await expect(row).toContainText('€123.45');
  await expect(region.getByText(`No updates since ${shortDay(35)}`)).toBeVisible();
  await expect(accounts.attention).toHaveCount(0);

  const bankLogo = region.getByTestId('account-bank-logo');
  for (const theme of ['light', 'dark'] as const) {
    await storeTheme(page, theme);
    await page.reload();
    await expectTheme(page, theme);
    await expect(bankLogo.locator('img:visible')).toHaveAttribute('src', LOGO_URL);
    await expect(bankLogo).toHaveCSS('width', '32px');
    await expect(bankLogo).toHaveCSS('height', '32px');
    await expectLogoPlate(bankLogo);
  }
});

test('opens an account in the panel without moving its row, and closing it by its button or by Back keeps the page scroll and focuses the row', async ({
  page,
  bankData,
}) => {
  const accountId = await dailySpending(page, bankData);
  await page.goto('/');
  await sidebar(page).link('Accounts').click();
  const accounts = accountsPage(page);
  const row = accounts.bank(BANK).getByRole('button', {name: /^Daily spending/});

  await accounts.balanceRange(accounts.total).getByRole('tab', {name: '3 months'}).click();
  await page.setViewportSize({width: 1100, height: 400});
  await expect(row).not.toBeInViewport();
  await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(row).toBeInViewport();
  const rowTop = (await boxOf(row)).y;
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/accounts\\?(?:.+&)?accountId=${accountId}$`));
  await animationsSettled(row);
  expect((await boxOf(row)).y).toBeCloseTo(rowTop, 0);
  const {panel} = accounts;
  await expect(accounts.panelName('Daily spending')).toBeVisible();
  await expect(accounts.panelBalance).toHaveText('€123.45');
  for (const [label, value] of [
    ['Status', `No updates since ${shortDay(35)}`],
    ['Access until', '1 Jan 2030'],
    ['Bank', BANK],
  ])
    await expect(accounts.property(label)).toContainText(value);
  await expect(accounts.removeBank(BANK)).toBeVisible();
  const transactions = panel.getByRole('region', {name: 'Transactions'});
  await expect(transactions.getByRole('listitem').first()).toBeVisible();

  const scroller = pageScroller(page);
  await wheelPage(row, (await boxOf(row)).y - page.viewportSize()!.height - 1);
  const closedAt = await scroller.evaluate((element) => element.scrollTop);
  expect(closedAt).toBeGreaterThan(0);
  await expect(row).not.toBeInViewport();
  await accounts.closePanel.click();
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
  await animationsSettled(row);
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(closedAt);

  await row.click();
  await expect(panel).toBeVisible();
  await accounts.balanceRange(panel).getByRole('tab', {name: '1 year'}).click();
  await wheelPage(row, (await boxOf(row)).y - page.viewportSize()!.height - 1);
  const leftAt = await scroller.evaluate((element) => element.scrollTop);
  await page.goBack();
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/\/accounts\?range=3m$/);
  await expect(row).toBeFocused();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(leftAt);
  await page.goBack();
  await expect(page).toHaveURL('/');
});

test('the close button of an open account stays whole while its details scroll under it', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  const accountId = await dailySpending(page, bankData);
  await page.goto(`/accounts?accountId=${accountId}`);
  const {panel, closePanel} = accountsPage(page);
  await expect(panel.getByRole('region', {name: 'Transactions'})).toBeVisible();
  await animationsSettled(panel);
  const {x, y, width} = await boxOf(closePanel);
  const topOfButton = () => coloursIn(page, {x: x + width / 2 - 3, y: y + 2, width: 6, height: 6});
  const before = await topOfButton();
  await panel.getByRole('heading', {name: 'Daily spending'}).hover();
  await page.mouse.wheel(0, 60);
  await expect(panel.locator('[data-edge-fade="top"][data-on]')).toBeAttached();
  await animationsSettled(panel);
  expect(await topOfButton()).toEqual(before);
});

test('with 3 months picked, an account’s panel lists all its transactions on Transactions', async ({
  page,
  bankData,
}) => {
  const accountId = await dailySpending(page, bankData);
  await page.goto(`/accounts?range=3m&accountId=${accountId}`);
  const transactions = accountsPage(page).panel.getByRole('region', {name: 'Transactions'});
  await expect(transactions.getByRole('listitem').first()).toBeVisible();
  await transactions.getByRole('link', {name: 'All'}).click();
  await expect(page).toHaveURL(/\/transactions\?/);
  expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(JSON.stringify([accountId]));
  await expect(transactionList(page).rows.filter({hasText: 'Provider purchase'})).toHaveCount(3);
});

test.describe('the Accounts total on a 320px phone', () => {
  test.beforeEach(async ({page}) => {
    await mockBankRefresh(page);
    await page.setViewportSize({width: 320, height: 852});
  });

  async function show(page: Page, bankData: BankData, accountsShown: TestBankAccountInput[]) {
    await bankData({bankName: BANK, accounts: accountsShown});
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.accounts).toHaveCount(accountsShown.length);
    return accounts;
  }

  for (const {name, accountsShown, total} of [
    {
      name: 'adds up euro balances in euros',
      accountsShown: [checking, savings],
      total: '€1,335.00',
    },
    {
      name: 'adds up dollar balances in dollars',
      accountsShown: [
        {...checking, currency: 'USD'},
        {...savings, currency: 'USD'},
      ],
      total: '$1,335.00',
    },
  ])
    test(name, async ({page, bankData}) => {
      const accounts = await show(page, bankData, accountsShown);
      await expect(accounts.totalFigure).toHaveText(total);
    });

  for (const {name, accountsShown, reason} of [
    {
      name: 'names both currencies, without a chart or its ranges, when neither can ever be converted into a main one',
      accountsShown: [checking, {...savings, currency: 'USD'}],
      reason: /^No total, because an exchange rate for EUR and USD is missing$/,
    },
    {
      name: 'says that no balance is known instead of a total, without a chart or its ranges',
      accountsShown: [
        {...checking, balance: undefined},
        {...savings, balance: undefined},
      ],
      reason: /^No balance known for \d/,
    },
  ])
    test(name, async ({page, bankData}) => {
      expect((await chooseCurrencyElsewhere(page, 'GBP')).status()).toBe(200);
      const accounts = await show(page, bankData, accountsShown);
      await expect(accounts.total.getByRole('paragraph').filter({hasText: reason})).toBeVisible();
      await expect(accounts.totalFigure).toHaveCount(0);
      await expect(accounts.total.getByTestId('chart-room')).toHaveCount(0);
      await expect(accounts.balanceRange(accounts.total)).toHaveCount(0);
    });

  test('without a total in any range there is no chart or range, and with one in another range alone both stay and lead to it', async ({
    page,
    bankData,
  }) => {
    await loseDollarRate(page, 'always');
    const {accounts} = await showDollars(page, bankData, '50.00', null);
    const range = accounts.balanceRange(accounts.total);
    await expect(accounts.total).toContainText(
      'No total, because an exchange rate for USD is missing',
    );
    await expect(accounts.total.getByTestId('chart-room')).toHaveCount(0);
    await expect(range).toHaveCount(0);
    const [said, first] = await Promise.all([boxOf(accounts.total), boxOf(accounts.banks.first())]);
    expect(first.y - (said.y + said.height)).toBeLessThan(40);

    await loseDollarRate(page, 'aYearAgo');
    await page.reload();
    await expect(accounts.total.getByTestId('chart-room')).toBeEmpty();
    await expect(accounts.balanceLine(accounts.total)).toHaveCount(0);
    await range.getByRole('tab', {name: 'All time'}).click();
    await expect(accounts.balanceLine(accounts.total)).toHaveAttribute('aria-valuetext', /€30\.00/);

    await loseDollarRate(page, 'atMonthEnds');
    await page.goto('/accounts');
    await range.getByRole('tab', {name: '3 months'}).click();
    await expect(accounts.balanceLine(accounts.total)).toHaveAttribute('aria-valuetext', /€30\.00/);
  });

  test('shows zero balances and their total as €0.00', async ({page, bankData}) => {
    const accounts = await show(page, bankData, [
      {...checking, balance: '0.00'},
      {...savings, balance: '0.00'},
    ]);
    await expect(accounts.bank(BANK).getByText('€0.00', {exact: true})).toHaveCount(3);
    await expect(accounts.totalFigure).toHaveText('€0.00');
    await expect(accounts.mix.getByText('€0.00', {exact: true})).toHaveCount(2);
  });

  test('adds up a negative and a positive balance to €0.00', async ({page, bankData}) => {
    const accounts = await show(page, bankData, [
      {...checking, balance: '-25.00'},
      {...savings, balance: '25.00'},
    ]);
    await expect(accounts.account('Example Checking')).toContainText('-€25.00');
    await expect(accounts.totalFigure).toHaveText('€0.00');
  });

  async function showDollars(
    page: Page,
    bankData: BankData,
    balance: string,
    inEuros: string | null,
    euros = [checking, savings],
  ) {
    await routeBankConnectionsApi(page, async (route) => {
      const response = await route.fetch();
      const connections = (await response.json()) as BankConnection[];
      await fulfillJson<BankConnection[]>(
        route,
        connections.map((connection) => ({
          ...connection,
          bankAccounts: connection.bankAccounts.map((account) =>
            account.name === 'Example Dollars'
              ? {...account, currentBalanceInBaseCurrency: inEuros}
              : account,
          ),
        })),
        response,
      );
    });
    const chosen = await page.request.put(`${API_URL}/reporting-currency`, {
      data: {currency: 'EUR'} satisfies ReportingCurrencyUpdateRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(chosen.ok()).toBe(true);
    const accounts = await show(page, bankData, [
      ...euros,
      {name: 'Example Dollars', currency: 'USD', cashAccountType: 'CACC', balance},
    ]);
    return {accounts, usd: accounts.account('Example Dollars')};
  }

  test('adds a dollar balance to the euro total by its converted amount', async ({
    page,
    bankData,
  }) => {
    const {accounts, usd} = await showDollars(page, bankData, '50.00', '46.00');
    await expect(usd).toContainText('$50.00');
    await expect(usd).toContainText('€46.00');
    await expect(accounts.totalFigure).toHaveText('€1,381.00');
  });

  for (const amount of ['0', '0.00', '-0.00'])
    test(`shows a dollar balance of ${amount} as $0.00 with no converted amount`, async ({
      page,
      bankData,
    }) => {
      const {accounts, usd} = await showDollars(page, bankData, amount, '0.00');
      await expect(usd).toContainText('$0.00');
      await expect(usd.getByText(/€/)).toHaveCount(0);
      await expect(accounts.totalFigure).toHaveText('€1,335.00');
    });

  test('adds a dollar balance of -0.00 that has no converted amount as nothing', async ({
    page,
    bankData,
  }) => {
    const {accounts} = await showDollars(page, bankData, '-0.00', null);
    await expect(accounts.totalFigure).toHaveText('€1,335.00');
  });

  test('names the currency without an exchange rate instead of a total, on Accounts, under its line since the last day with a total, and on Home', async ({
    page,
    bankData,
  }) => {
    await loseDollarRate(page);
    const {accounts} = await showDollars(page, bankData, '50.00', null);
    const reason = 'No total, because an exchange rate for USD is missing';
    const said = accounts.total.getByText(/^(No |The line )/).filter({visible: true});
    await expect(said).toHaveText([
      reason,
      /^The line stops after \d+ \w+( \d{4})?, because an exchange rate for USD is missing$/,
    ]);
    await expect(accounts.totalFigure).toHaveCount(0);
    await expect(accounts.total.getByRole('slider')).toHaveAttribute('aria-valuetext', /€30\.00/);

    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('/');
    const {balance} = home(page);
    await expect(balance).toContainText('—');
    await expect(balance.getByText(reason)).toBeVisible();
    await page.setViewportSize({width: 390, height: 844});
    await expect(balance.getByText('No rate for USD', {exact: true})).toBeVisible();
    await expect(balance).toHaveAccessibleName(new RegExp(`^${reason}`));
    await expectNoHorizontalOverflow(page);
  });

  test('says why the line stops when only dollars without an exchange rate are left, beside their total', async ({
    page,
    bankData,
  }) => {
    await loseDollarRate(page);
    const emptied = [checking, savings].map((account) => ({...account, balance: '0.00'}));
    const {accounts} = await showDollars(page, bankData, '50.00', null, emptied);
    await expect(accounts.totalFigure).toHaveText('$50.00');
    await expect(accounts.total.getByText(/^(No |The line )/).filter({visible: true})).toHaveText([
      /^The line stops after \d+ \w+( \d{4})?, because an exchange rate for USD is missing$/,
    ]);
    await expect(accounts.total.getByRole('slider')).toHaveAttribute('aria-valuetext', /€30\.00/);
  });

  test('takes a negative dollar balance off the euro total by its converted amount', async ({
    page,
    bankData,
  }) => {
    const {accounts, usd} = await showDollars(page, bankData, '-50.00', '-46.00');
    await expect(usd).toContainText('-€46.00');
    await expect(accounts.totalFigure).toHaveText('€1,289.00');
  });

  test('shows a cent converted to €0.00, with the total inside its card and no sideways scroll', async ({
    page,
    bankData,
  }) => {
    const {accounts, usd} = await showDollars(page, bankData, '0.01', '0.00');
    await expect(usd).toContainText('€0.00');
    const [cardBox, totalBox] = await Promise.all([
      boxOf(accounts.total),
      boxOf(accounts.totalFigure),
    ]);
    expect(totalBox.x + totalBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    await expectNoHorizontalOverflow(page);
  });
});

test('keeps the account list usable at phone widths and with enlarged text', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  await bankData({bankName: BANK, accounts: [{...checking, balance: '123.45'}]});
  await page.setViewportSize({width: 393, height: 852});
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const heading = page.getByRole('heading', {name: 'Accounts', level: 1});
  const group = accounts.bank(BANK);
  const row = accounts.account('Example Checking');
  await expect(row).toBeVisible();
  await expect(accounts.main.getByRole('button', {name: 'Connect a bank'})).toHaveCount(0);
  const [headingBox, groupBox, rowBox] = await Promise.all([
    boxOf(heading),
    boxOf(group),
    boxOf(row),
  ]);
  expect(headingBox.height).toBe(44);
  expect(groupBox.x).toBeCloseTo(20, 0);
  expect(groupBox.x + groupBox.width).toBeCloseTo(373, 0);
  expect(rowBox.height).toBeGreaterThanOrEqual(60);
  await expectNoHorizontalOverflow(page);

  await page.setViewportSize({width: 320, height: 852});
  await expect(sidebar(page).current).toHaveAccessibleName('Home');
  const [narrowGroup, tabBox] = await Promise.all([
    boxOf(group),
    boxOf(sidebar(page).link('Home')),
  ]);
  expect(narrowGroup.x + narrowGroup.width).toBeLessThanOrEqual(320);
  expect(tabBox.height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalOverflow(page);

  await atDoubleText(page, async () => {
    await expect(row).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await accounts.main.getByRole('link', {name: 'Back to Home'}).click();
    await expect(page).toHaveURL('/');
    await page.getByRole('link', {name: /^(Accounts|\d+ accounts?)/}).click();
    await expect(row).toBeVisible();
    await accounts.main.getByRole('link', {name: 'Back to Home'}).click();
    await expect(page).toHaveURL('/');
    await page.goForward();
    await expect(row).toBeVisible();
  });
});

async function importedAccounts(page: Page, bankData: BankData) {
  await mockBankRefresh(page);
  await mockBankLogos(page, [
    {name: 'ING', country: 'NL', logoUrl: ING_LOGO_URL},
    {name: BANK, country: 'NL', logoUrl: LOGO_URL},
  ]);
  await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: LOGO_URL});
  await bankData({
    bankName: BANK,
    syncedAt: new Date(Date.now() - 150 * 60_000).toISOString(),
    accounts: [checking],
  });
  const imported = (name: string, coveredDaysAgo: number): TestBankAccountInput => ({
    name,
    transactionsFetchedThrough: day(coveredDaysAgo),
    transactions: [{amount: '-5.00', bookingDate: day(coveredDaysAgo + 20)}],
  });
  const files = await bankData({
    statementFiles: true,
    accounts: [
      imported('Example Card', 400),
      imported('Example Wallet', 40),
      imported('Example Pocket', 5),
    ],
  });
  const [card, wallet, pocket] = files.bankAccounts;
  await patchAccount(page, files.connectionId, card.id, {bankName: 'example bank'});
  await patchAccount(page, files.connectionId, wallet.id, {bankName: 'ING'});
  return {pocketId: pocket.id};
}

test('lists imported accounts under their bank or Unknown bank, and offers to add a newer statement to a stale one', async ({
  page,
  bankData,
}) => {
  await importedAccounts(page, bankData);
  await page.goto('/accounts');

  const accounts = accountsPage(page);
  const example = accounts.bank(BANK);
  await expect(example.getByText(/Synced|No updates/)).toHaveCount(0);
  await expect(example.getByRole('listitem')).toHaveCount(2);
  await expect(accounts.account('Example Card')).toContainText('Imported');
  await expect(example.getByRole('button', {name: 'Add a newer statement'})).toHaveCount(0);
  const ing = accounts.bank('ING');
  await expect(ing.getByTestId('account-bank-logo').locator('img:visible')).toHaveAttribute(
    'src',
    ING_LOGO_URL,
  );
  const staleSince = shortDay(40);
  await expect(ing.getByText(`Nothing after ${staleSince}`)).toBeVisible();
  const unknownBank = accounts.bank('Unknown bank');
  await expect(accounts.account('Example Pocket')).toContainText('Imported');
  await expect(unknownBank.getByText(/nothing after/i)).toHaveCount(0);
  await expect(accounts.banks.last()).toHaveAccessibleName('Unknown bank');
  await expect(accounts.attention).toHaveCount(0);

  await page.setViewportSize({width: 1480, height: 900});
  const titleRows: number[] = [];
  for (const [name, status, colour] of [
    ['Example Pocket', `Up to ${shortDay(5)}`, 'ink'],
    ['Example Wallet', `Up to ${staleSince}`, 'attention'],
  ] as const) {
    await accounts.account(name).click();
    await expect(accounts.property('Status')).toHaveText(status);
    await expect(accounts.property('Status').getByText(/^Up to/)).toHaveCSS(
      'color',
      await themeColour(page, colour),
    );
    await animationsSettled(accounts.panel);
    expect(new Set(await heightsOf(accounts.panel.locator('dl'))).size).toBe(1);
    const newer = accounts.panel.getByRole('button', {name: 'Add a newer statement'});
    await expect(newer).toHaveAttribute('data-variant', 'text');
    titleRows.push(...(await heightsOf(newer.locator('xpath=../..'))));
    await accounts.closePanel.click();
    await expect(accounts.panel).toBeHidden();
  }
  expect(new Set(titleRows).size).toBe(1);

  await ing.getByRole('button', {name: 'Add a newer statement'}).click();
  await expect(addDataPage(page).heading('Find your bank')).toBeFocused();
  await addDataPage(page).root.getByRole('button', {name: 'Accounts', exact: true}).click();
  await expect(ing.getByRole('button', {name: 'Add a newer statement'})).toBeFocused();
});

test('changes an imported account’s bank from its panel, which moves it under that bank', async ({
  page,
  bankData,
}) => {
  const {pocketId} = await importedAccounts(page, bankData);
  await page.goto(`/accounts?accountId=${pocketId}`);
  const accounts = accountsPage(page);
  const ing = accounts.bank('ING');
  const staleLine = ing.getByText(`Example Wallet · nothing after ${shortDay(40)}`);
  await expect(accounts.panel).toContainText('Unknown bank');
  const bank = accounts.edit('Bank');
  await expect(bank).toHaveText('BankChoose a bank');
  await bank.click();
  const choices = accounts.panel.getByRole('option');
  const choice = (name: string) => accounts.panel.getByRole('option', {name, exact: true});
  await expect(choices).toHaveCount(2);
  await expect(choice(BANK).locator('img:visible')).toHaveAttribute('src', LOGO_URL);
  await expect(choice('ING').locator('img:visible')).toHaveAttribute('src', ING_LOGO_URL);
  const note = page.getByText(
    'Files you import into this account later need to come from this bank.',
  );
  await expect(note).toBeVisible();
  await accounts.findBank.fill('Example Savings Bank');
  await accounts.panel.getByRole('button', {name: 'Use "Example Savings Bank"'}).click();
  await expect(bank).toHaveText('BankExample Savings Bank');
  await expect(bank).toBeFocused();
  await expect(
    accounts.bank('Example Savings Bank').getByRole('button', {name: /^Example Pocket/}),
  ).toBeVisible();
  await expect(accounts.bank('Unknown bank')).toHaveCount(0);

  await bank.click();
  await choice('ING').click();
  await expect(ing.getByRole('button', {name: /^Example Pocket/})).toBeVisible();
  await expect(staleLine).toBeVisible();
  await expect(ing.getByRole('button', {name: 'Add a newer statement'})).toBeVisible();
  await expectAccessible(page);
});

test('finds a bank whatever its spaces and capitals, says why its list is off while offline, and tries a typed bank again in the same place', async ({
  page,
  context,
  bankData,
}) => {
  const {pocketId} = await importedAccounts(page, bankData);
  await page.goto(`/accounts?accountId=${pocketId}`);
  const accounts = accountsPage(page);
  const {panel, findBank} = accounts;
  const use = panel.getByRole('button', {name: 'Use "Example Savings Bank"'});
  const note = panel.getByText('Files you import into this account later need to come from');
  await accounts.edit('Bank').click();
  await animationsSettled(panel);
  const search = await boxOf(findBank);
  await context.setOffline(true);
  await expect(panel.getByRole('status').filter({hasText: 'Connect to save'})).toBeVisible();
  expect(await boxOf(findBank)).toEqual(search);
  await context.setOffline(false);
  await findBank.fill('example  bank');
  await expect(panel.getByRole('option')).toHaveText([BANK]);

  await findBank.fill('Example Savings Bank');
  await context.setOffline(true);
  await expect(use).toBeDisabled();
  await context.setOffline(false);
  await expect(use).toBeEnabled();

  const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
    times: 1,
    then: (route) => fulfillError(route, 500),
  });
  const {y} = await boxOf(note);
  try {
    await findBank.press('Enter');
    await expect.poll(() => release.held.length).toBe(1);
  } finally {
    release();
  }
  await expect(
    panel.getByRole('alert').filter({hasText: /Couldn't change the bank/}),
  ).toBeVisible();
  expect((await boxOf(note)).y).toBe(y);
  const again = panel.getByRole('button', {name: 'Try again'});
  expect((await boxOf(again)).y).toBeGreaterThan(y);
  await again.click();
  await expect(accounts.edit('Bank')).toHaveText('BankExample Savings Bank');
});

test('says an account that is not among the owner’s is not found, and closes back to the list', async ({
  page,
  bankData,
}) => {
  await mockBankRefresh(page);
  await bankData({bankName: BANK, accounts: [checking, savings]});
  await page.goto('/upcoming');
  await page.goto('/accounts?accountId=00000000-0000-4000-8000-0000000000ff');
  const accounts = accountsPage(page);
  await expect(
    accounts.panel.getByRole('heading', {name: "Couldn't find this account"}),
  ).toBeVisible();
  await expect(accounts.accounts).toHaveCount(2);
  await accounts.panel.getByRole('button', {name: 'Close', exact: true}).last().click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(accounts.panel).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/upcoming$/);
});

test('shows the ways to add data without accounts', async ({page, freshAccount: _account}) => {
  await page.goto('/accounts');
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Connect a bank'}).first()).toBeVisible();
});

test.describe('when accounts or Wisp cannot load', () => {
  test('says Wisp is not answering, without mentioning sessions, when the first check fails', async ({
    page,
  }) => {
    await loseConnection(page, `${API_URL}/accounts/me`);
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
    await expect(page.locator('body')).toContainText('Try again in a moment.');
    await expect(page.locator('body')).not.toContainText(/session/i);
  });

  test('shows a retryable error when accounts cannot load', async ({
    page,
    freshAccount: _account,
  }) => {
    let connectionRequests = 0;
    let answerRetry!: () => void;
    const retryHeld = new Promise<void>((resolve) => (answerRetry = resolve));
    await routeBankConnectionsApi(page, async (route) => {
      connectionRequests += 1;
      if (connectionRequests > 1) await retryHeld;
      await fulfillError(route, 503, 'Service unavailable');
    });
    await page.goto('/accounts');

    await expect(page.getByRole('heading', {name: 'Accounts', exact: true})).toBeVisible();
    const alert = page.getByRole('alert');
    await expect(alert.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    await expect(alert).toHaveText("Couldn't load accountsSomething went wrong on our side.");
    expect(connectionRequests).toBe(1);
    try {
      await page.getByRole('button', {name: 'Try again'}).click();
      await expect(page.getByRole('button', {name: 'Trying again…'})).toBeVisible();
      await expect.poll(() => connectionRequests).toBe(2);
    } finally {
      answerRetry();
    }
    await expect(page.getByRole('button', {name: 'Try again'})).toBeEnabled();
    await expect(alert).toContainText('Something went wrong on our side.');
  });

  test('loads accounts once when Wisp answers after an unanswered first session check', async ({
    page,
    freshAccount: _account,
  }) => {
    let connectionRequests = 0;
    await routeBankConnectionsApi(page, async (route) => {
      connectionRequests += 1;
      await fulfillError(route, 503, 'Service unavailable');
    });
    await loseConnection(page, '**/accounts/me', {times: 1});
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
    await expect(page.getByText('Try again in a moment.')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    expect(connectionRequests).toBe(1);
  });

  test('says how long to wait when the first check is rate-limited', async ({
    page,
    freshAccount: _account,
  }) => {
    await rateLimited(page, '**/accounts/me');
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {level: 1})).toHaveText("Couldn't open Wisp");
    await expect(page.getByText('Too many requests. Try again in about 30 seconds.')).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  });
});
