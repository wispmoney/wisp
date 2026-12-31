import type {
  ReportingCurrency,
  ScopedBankBalanceTrend,
  TestBankAccountInput,
} from '@wisp/contracts';
import {format, parseISO, subDays} from 'date-fns';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  home,
  test,
  transactionDetails,
} from '../../fixtures';
import {
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
  holdRequests,
  mockApi,
  mockBankRefresh,
  worstCaseReply,
} from '../../utils/api-mocks';
import {animationsSettled, boxOf, wheelIntoView} from '../../utils/layout';
import {expectDotWhereFaintStarts} from '../../utils/panel-chart';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';

const daysAgo = (days: number) => format(subDays(new Date(), days), 'yyyy-MM-dd');
const label = (date: string) =>
  format(parseISO(date), date.startsWith(daysAgo(0).slice(0, 4)) ? 'd MMM' : 'd MMM yyyy');

const SHOWN: TestBankAccountInput = {
  name: 'Example Checking',
  balance: '1000.00',
  transactionsFetchedThrough: daysAgo(20),
  transactions: [{amount: '-10.00', bookingDate: daysAgo(60)}],
};
const PAYMENTS = [
  {amount: '500.00', bookingDate: daysAgo(70)},
  {amount: '-200.00', bookingDate: daysAgo(5)},
];
const HIDDEN: TestBankAccountInput = {
  name: 'Example Savings',
  balance: '300.00',
  hidden: true,
  transactionsFetchedThrough: daysAgo(2),
  transactions: PAYMENTS,
};

test.use({serviceWorkers: 'block', viewport: {width: 1440, height: 900}});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

for (const [name, accounts, lastDay] of [
  ['a hidden account whose data goes on longer than the shown ones', [SHOWN, HIDDEN], daysAgo(2)],
  ['a hidden account when every account is hidden', [HIDDEN], daysAgo(2)],
  [
    'an account whose transactions were never fetched completely',
    [SHOWN, {name: 'Example Savings', balance: '300.00', transactions: PAYMENTS}],
    daysAgo(0),
  ],
] satisfies [string, TestBankAccountInput[], string][])
  test(`the details of ${name} draw its own line through its own last known day`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({bankName: 'Example Bank', accounts});
    const {panel, ...parts} = accountsPage(page);
    await page.goto(`/accounts?accountId=${bankAccounts[bankAccounts.length - 1].id}`);
    const chart = parts.balanceLine(panel);
    await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await chart.focus();
    await page.keyboard.press('End');
    await expect(parts.readLabel(panel)).toHaveText(`Balance on ${label(lastDay)}`);
    await expect(parts.panelBalance).toHaveText('€300.00');
    await expect(panel.getByText(/ha(s|ve) no data after/)).toHaveCount(0);
  });

test('the details of a hidden account that is far out of date run on faint to today from the dot on its last covered day, and no amount stands beside a later day', async ({
  page,
  bankData,
}) => {
  const lastDay = daysAgo(120);
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [
      {
        ...HIDDEN,
        transactionsFetchedThrough: lastDay,
        transactions: [{amount: '500.00', bookingDate: daysAgo(200)}],
      },
    ],
  });
  const {panel, ...parts} = accountsPage(page);
  await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
  const chart = parts.balanceLine(panel);
  const note = parts.balanceNote(panel);
  await expect(note).toHaveText(/^Same as on /);
  await expect(chart.getByText(label(lastDay), {exact: true})).toBeVisible();
  await animationsSettled(chart);
  await expectDotWhereFaintStarts(chart);
  await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
  await expect(chart).toHaveAccessibleName('Balance at the end of each day');
  await expect(note).toHaveText(`No data after ${label(lastDay)}`);
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(parts.readLabel(panel)).toHaveText(`Balance on ${label(lastDay)}`);
  const transactions = parts.transactionsOf(panel);
  await expect(transactions).toContainText(`Transactions, ${label(lastDay)}`);
  expect(new URL((await transactions.getAttribute('href'))!, page.url()).search).toContain(lastDay);
  await expect(parts.panelBalance).toHaveText('€300.00');
  const spoken = (date: string) => format(parseISO(date), 'd MMMM');
  await expect(chart).toHaveAttribute(
    'aria-valuetext',
    `${spoken(daysAgo(1))}, no data after ${spoken(lastDay)}`,
  );
  await expect(chart.locator('[data-chart-guide], [data-chart-pin]')).toHaveCount(0);
  await parts.openTable(panel).click();
  await expect(parts.balanceTable.getByRole('row').nth(1)).toContainText('No data');
  await expect(parts.balanceTable).not.toContainText('€');
});

test('the details of a hidden account show the days missing between two statements, inside the range and at its start', async ({
  page,
  freshAccount: _account,
}) => {
  const file = (name: string, opening: string, closing: string, days: number[]) =>
    statementFile(
      name,
      camt053({
        opening,
        closing,
        entries: days.map((day) => ({amount: '-10.00', day: daysAgo(day), info: 'Example Shop'})),
      }),
    );
  const {accounts: imported} = await importStatements(page.request, [
    file('before.xml', '920.00', '900.00', [100, 110]),
    file('after.xml', '2420.00', '2400.00', [2, 12]),
  ]);
  const [{id}] = imported;
  const connections = (await (await page.request.get(`${API_URL}/bank-connections`)).json()) as {
    id: string;
    bankAccounts: {id: string}[];
  }[];
  const connection = connections.find(({bankAccounts}) =>
    bankAccounts.some((one) => one.id === id),
  )!;
  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connection.id}/accounts/${id}`,
    {data: {isHidden: true}, headers: APP_ORIGIN_HEADERS},
  );
  expect(hidden.status()).toBe(200);

  const {panel, ...parts} = accountsPage(page);
  await page.goto(`/accounts?accountId=${id}`);
  const chart = parts.balanceLine(panel);
  await animationsSettled(chart);
  await expect(chart).toHaveAccessibleName('Balance at the end of each month');
  await expect(chart.locator('[data-chart-missing]')).toHaveCount(1);
  await expect(parts.hiddenList.getByText(/\s· Imported$/)).toBeVisible();
  await parts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
  await expect(chart).toHaveAccessibleName('Balance at the end of each day');
  await expect(chart.locator('[data-chart-missing]')).toHaveCount(1);
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(parts.balanceNote(panel)).toHaveText(/^No balance known for \d/);
  await parts.openTable(panel).click();
  await expect(parts.balanceTable.getByText('Not known').first()).toBeVisible();
});

for (const width of [390, 1440])
  test(`at ${width}px, Back from Transactions returns to the link that was followed in the account's details: of a read day, of one transaction or of all`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 600});
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Checking',
          balance: '100.00',
          transactionsFetchedThrough: daysAgo(40),
          transactions: [{amount: '10.00', bookingDate: daysAgo(80)}],
        },
      ],
    });
    const accounts = accountsPage(page);
    await page.goto('/accounts');
    await accounts.account('Example Checking').click();
    const {panel} = accounts;
    await accounts.balanceRange(panel).getByRole('tab', {name: '3 months'}).click();
    const chart = accounts.balanceLine(panel);
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await chart.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    const transactions = accounts.transactionsOf(panel);
    await transactions.click();
    await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
    await page.goBack();
    await expect(accounts.readLabel(panel)).toHaveText(`Balance on ${label(daysAgo(40))}`);
    await expect(transactions).toBeFocused();
    const recent = panel.getByRole('region', {name: 'Transactions'});
    const heading = page.getByRole('heading', {
      name: 'Transactions',
      level: 1,
      includeHidden: true,
    });
    for (const {link, opened} of [
      {link: recent.getByRole('listitem').getByRole('link'), opened: transactionDetails(page).step},
      {link: recent.getByRole('link', {name: 'All'}), opened: heading},
    ]) {
      await wheelIntoView(page, link);
      await link.hover();
      await animationsSettled(panel);
      const {y} = await boxOf(link);
      await link.click();
      await expect(opened).toBeVisible();
      await page.goBack();
      await expect(panel).toBeVisible();
      await expect(link).toBeFocused();
      await expect.poll(async () => Math.abs((await boxOf(link)).y - y)).toBeLessThan(1);
    }
  });

for (const {width, opened} of [
  {width: 390, opened: ['Example Checking']},
  {width: 1100, opened: ['Example Checking', 'Example Savings']},
])
  test(`at ${width}px, Back closes the open account and focuses its row after opening ${opened.join(' and then ')}, and Close pressed twice stays on Accounts`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 800});
    await bankData({
      bankName: 'Example Bank',
      accounts: [{name: 'Example Checking'}, {name: 'Example Savings'}],
    });
    await page.goto('/');
    await home(page).arrived();
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const {panel} = accounts;
    const last = opened[opened.length - 1];
    for (const name of opened) {
      await accounts.account(name).click();
      await expect(panel.getByRole('heading', {name})).toBeVisible();
    }
    await page.goBack();
    await expect(panel).toBeHidden();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.account(last)).toBeFocused();

    await accounts.account(last).click();
    await expect(panel).toBeVisible();
    await accounts.closePanel.evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
    await expect(panel).toBeHidden();
    await expect(accounts.account(last)).toBeFocused();
    await page.goForward();
    await expect(panel.getByRole('heading', {name: last})).toBeVisible();
  });

test('a year asked for before a new balance is saved, and answered after another range is shown, draws the new balance', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    statementFiles: true,
    accounts: [
      {
        name: 'Example Card',
        balance: '1000.00',
        transactionsFetchedThrough: daysAgo(0),
        transactions: [{amount: '500.00', bookingDate: daysAgo(150)}],
      },
    ],
  });
  const release = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`, {
    serverFirst: true,
    times: 1,
    when: (request) => /(?=.*interval=month)(?=.*bankAccountIds)/.test(request.url()),
  });
  const {panel, ...parts} = accountsPage(page);
  const chart = parts.balanceLine(panel);
  const range = parts.balanceRange(panel);
  try {
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    await expect.poll(() => release.held).toHaveLength(1);
    await range.getByRole('tab', {name: '3 months'}).click();
    await expect(chart).toHaveAccessibleName('Balance at the end of each day');
    await parts.edit('Balance').click();
    await parts.balanceToday.fill('1500.00');
    await parts.balanceToday.press('Enter');
    await expect(parts.panelBalance).toHaveText('€1,500.00');
  } finally {
    release();
  }
  await (await release.held[0].response())?.finished();
  await range.getByRole('tab', {name: '1 year'}).click();
  await expect(chart).toHaveAccessibleName('Balance at the end of each month');
  await chart.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuetext', /€1,500\.00/);
});

test('the details of an account that never had a balance say so, without a chart or its ranges', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [{name: 'Example Checking', transactions: PAYMENTS}],
  });
  const {panel, ...parts} = accountsPage(page);
  await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
  await expect(panel.getByText('No balance known yet')).toBeVisible();
  await expect(panel.getByText('It appears once your bank or a file gives one.')).toBeVisible();
  await expect(parts.balanceRange(panel)).toHaveCount(0);
  await expect(parts.balanceLine(panel)).toHaveCount(0);
});

test('a total without any day of data before it has no chart or ranges, also while a main currency has to be chosen', async ({
  page,
  bankData,
}) => {
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {name: 'Example Checking', balance: '1000.00'},
      {
        name: 'Example Pounds',
        currency: 'GBP',
        transactionsFetchedThrough: daysAgo(2),
        transactions: PAYMENTS,
      },
    ],
  });
  const settings = {...SETTLED_REPORTING_CURRENCY, connectedCurrencies: ['EUR', 'GBP']};
  await mockApi<ReportingCurrency>(page, `${API_URL}/reporting-currency`, settings);
  await page.goto('/accounts');
  const {total, balanceRange, totalFigure, account} = accountsPage(page);
  await expect(totalFigure).toHaveText('€1,000.00');
  await expect(account('Example Checking')).toBeVisible();
  await expect(balanceRange(total)).toHaveCount(0);
  await expect(total.getByTestId('chart-room')).toHaveCount(0);

  await mockApi<ReportingCurrency>(page, `${API_URL}/reporting-currency`, {
    ...settings,
    currency: null,
    setupRequired: true,
  });
  await page.reload();
  await expect(page.getByText('Which currency should totals use?')).toBeVisible();
  await expect(totalFigure).toHaveText('€1,000.00');
  await expect(balanceRange(total)).toHaveCount(0);
  await expect(total.getByTestId('chart-room')).toHaveCount(0);
});

test('while a main currency has to be chosen, a total beside an account that once held another currency has no chart or ranges', async ({
  page,
  bankData,
}) => {
  await bankData({
    bankName: 'Example Bank',
    accounts: [
      {...SHOWN, transactionsFetchedThrough: daysAgo(2)},
      {
        name: 'Example Pounds',
        currency: 'GBP',
        balance: '0.00',
        transactionsFetchedThrough: daysAgo(2),
        transactions: [
          {amount: '50.00', bookingDate: daysAgo(70)},
          {amount: '-50.00', bookingDate: daysAgo(5)},
        ],
      },
    ],
  });
  await mockApi<ReportingCurrency>(page, `${API_URL}/reporting-currency`, {
    ...SETTLED_REPORTING_CURRENCY,
    connectedCurrencies: ['EUR', 'GBP'],
    currency: null,
    setupRequired: true,
  });
  await worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
    const response = await route.fetch();
    const trend = (await response.json()) as ScopedBankBalanceTrend;
    const periods = trend.periods.map((period) => ({
      ...period,
      total: null,
      accounts: period.accounts.map((account) => ({...account, balance: null})),
    }));
    await fulfillJson<ScopedBankBalanceTrend>(
      route,
      {...trend, baseCurrency: null, periods},
      response,
    );
  });
  await page.goto('/accounts');
  const {total, balanceRange, totalFigure} = accountsPage(page);
  await expect(page.getByText('Which currency should totals use?')).toBeVisible();
  await expect(totalFigure).toHaveText('€1,000.00');
  await expect(balanceRange(total)).toHaveCount(0);
  await expect(total.getByTestId('chart-room')).toHaveCount(0);
});
