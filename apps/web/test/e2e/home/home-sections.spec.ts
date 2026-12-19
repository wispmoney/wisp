import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, sidebar, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';

const RECENT_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

const standingOut = () => {
  const data = homeBankData({
    november: [
      paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
      paid('2026-11-02', '-480.00', 'Example Furniture', 'SHOPPING'),
      paid('2026-11-03', '-20.50', 'Example Gym', 'HEALTH'),
    ],
  });
  data.accounts[0].transactions!.push(
    ...RECENT_MONTHS.map((month) => paid(`${month}-14`, '-12.50', 'Example Mobile', 'SERVICES')),
    paid('2026-10-14', '-15.00', 'Example Mobile', 'SERVICES'),
    ...[...RECENT_MONTHS, '2026-10'].map((month) =>
      paid(`${month}-02`, '-35.00', 'Example Energy', 'HOUSING_AND_UTILITIES'),
    ),
    paid('2026-10-20', '-20.50', 'Example Gym', 'HEALTH'),
    paid('2026-10-27', '-20.50', 'Example Gym', 'HEALTH'),
  );
  return data;
};

const sectionNames = (page: Parameters<typeof home>[0]) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('shows the month, what needs the owner, what stands out, what is coming up and the latest transactions, each leading to its page', async ({
  page,
  bankData,
}) => {
  const data = standingOut();
  const {
    bankAccounts: [{transactionIds}],
  } = await bankData(data);
  const idOf = (counterpartyName: string, bookingDate: string) =>
    transactionIds[
      data.accounts[0].transactions!.findIndex(
        (row) => row.counterpartyName === counterpartyName && row.bookingDate === bookingDate,
      )
    ];
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');

  await expect(home(page).pace.getByText('€1,701', {exact: true})).toBeVisible();
  await expect(
    home(page).pace.getByText('€294 more than usual by 5 Nov', {exact: true}),
  ).toBeVisible();
  await expect(home(page).balance.getByText('€24,300', {exact: true})).toBeVisible();
  await expect(home(page).balance).toHaveText(/^Balance€/);
  await expect(home(page).balance.getByText('€91 due by 19 Nov', {exact: true})).toBeVisible();
  await expect(home(page).section('Needs you').getByRole('listitem')).toHaveText([
    '3 uncategorized transactionsChoose their categoriesCategorize',
  ]);
  const standsOut = home(page).section('Stands out this month');
  await expect(standsOut.getByRole('listitem')).toHaveText([
    'Shopping is €423 above usual€480 so far · usually €57 by 5 Nov',
    'Example Mobile went up €2.50€15.00 since 14 Oct',
    'New recurring payment: Example Gym€20.50 · first on 20 Oct',
    'One-off purchase: Example Furniture€480.00 on 2 Nov · Shopping',
  ]);
  const coming = home(page).section('Coming up');
  await expect(coming.getByRole('listitem')).toHaveText([
    '1 late payment',
    'Example GymTue 10 Nov€20.50',
    'Example MobileSat 14 Nov€15.00',
    'Example GymTue 17 Nov€20.50',
  ]);
  const latest = home(page).section('Latest transactions');
  await expect(latest.getByRole('listitem')).toHaveCount(6);
  await expect
    .poll(() => sectionNames(page))
    .toEqual([
      'This month',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ]);
  await expectAccessible(page);

  const series = /^\/recurring\?series=[0-9a-f]{32}$/;
  const mobile = await standsOut
    .getByRole('link', {name: /^Example Mobile went up/})
    .getAttribute('href');
  for (const [link, href] of [
    [home(page).pace, '/insights'],
    [home(page).balance, '/accounts'],
    [
      standsOut.getByRole('link', {name: /^Shopping is/}),
      '/insights/categories/SHOPPING?period=month',
    ],
    [standsOut.getByRole('link', {name: /^Example Mobile went up/}), series],
    [standsOut.getByRole('link', {name: /^New recurring payment/}), series],
    [
      standsOut.getByRole('link', {name: /^One-off purchase/}),
      `/transactions?transactionId=${idOf('Example Furniture', '2026-11-02')}`,
    ],
    [coming.getByRole('link', {name: '1 late payment'}), '/recurring'],
    [coming.getByRole('link', {name: /^Example Mobile/}), mobile!],
    [coming.getByRole('link', {name: 'All', exact: true}), '/recurring'],
    [
      latest.getByRole('link', {name: /^Example Gym 3 Nov/}),
      `/transactions?transactionId=${idOf('Example Gym', '2026-11-03')}`,
    ],
    [latest.getByRole('link', {name: 'All', exact: true}), '/transactions'],
  ] as const)
    await expect(link).toHaveAttribute('href', href);
});

test('a line about a recurring payment opens it, and hiding the payment there takes the line off Home', async ({
  page,
  bankData,
}) => {
  await bankData(standingOut());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const standsOut = home(page).section('Stands out this month');
  const mobile = standsOut.getByRole('link', {name: /^Example Mobile went up/});
  await mobile.click();
  const detail = page.getByRole('region', {name: 'Recurring payment details'});
  await expect(detail).toContainText('Example Mobile');
  await detail.getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await sidebar(page).link('Home').click();
  await expect(standsOut.getByRole('listitem')).toHaveCount(3);
  await expect(mobile).toHaveCount(0);
});

test('a category below its usual reads so, and a month with nothing unusual gives the section’s place to the latest transactions', async ({
  page,
  bankData,
}) => {
  const lateInMonth = [
    paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
    paid('2026-11-03', '-100.00', 'Example Market', 'GROCERIES'),
    paid('2026-11-11', '-200.00', 'Example Store', 'SHOPPING'),
    paid('2026-11-12', '-30.00', 'Example Transit', 'TRANSPORTATION'),
    paid('2026-11-16', '-15.00', 'Example Taxi', 'TRANSPORTATION'),
    paid('2026-11-18', '-30.00', 'Example Cinema', 'ENTERTAINMENT'),
    paid('2026-11-19', '-10.00', 'Example Pharmacy', 'HEALTH'),
  ];
  await bankData(homeBankData({november: lateInMonth, through: '2026-11-24'}));
  await page.clock.setFixedTime(new Date('2026-11-24T12:00:00.000Z'));
  await page.goto('/');
  const latest = home(page).section('Latest transactions').getByRole('listitem');
  await expect(home(page).section('Stands out this month').getByRole('listitem')).toHaveText([
    'Groceries is €300 below usual€100 so far · usually €400 by 24 Nov',
  ]);
  await expect(latest).toHaveCount(6);

  await bankData({
    syncedAt: '2026-11-24T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-24',
        transactions: [
          paid('2026-11-09', '-100.00', 'Example Grocer', 'GROCERIES'),
          paid('2026-11-15', '-100.00', 'Example Market', 'GROCERIES'),
          paid('2026-11-21', '-100.00', 'Example Grocer', 'GROCERIES'),
        ],
      },
    ],
  });
  await page.reload();
  await expect(latest).toHaveCount(8);
  await expect(home(page).section('Stands out this month')).toHaveCount(0);
});

test('a month without data yet says how far the data runs, dates the balance and gives the free rows to the latest transactions', async ({
  page,
  bankData,
}) => {
  const data = homeBankData({through: '2026-10-28'});
  const [account] = data.accounts;
  account.transactions = account.transactions!.map((row) =>
    row.counterpartyName === 'Example Housing'
      ? {...row, bookingDate: `${row.bookingDate!.slice(0, 8)}20`}
      : row,
  );
  await bankData(data);
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');

  await expect(home(page).pace.getByText('Your data ends on 28 Oct', {exact: true})).toBeVisible();
  await expect(home(page).paceLine).toHaveCount(0);
  await expect(home(page).balance).toContainText('Balance on 28 Oct');
  await expect(home(page).balance.getByText('Nothing due soon', {exact: true})).toBeVisible();
  await expect(home(page).section('Latest transactions').getByRole('listitem')).toHaveCount(12);
  await expect(home(page).section('Coming up')).toHaveCount(0);
});

test('Needs you lists a bank that stopped, then one whose access ends soon, and Reconnect goes to the bank', async ({
  page,
  bankData,
}) => {
  const endsIn = (days: number) =>
    new Date(HOME_NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  const synced = '2026-11-05T11:00:00.000Z';
  await bankData({
    bankName: 'Sample Bank',
    syncedAt: synced,
    syncStatus: 'RATE_LIMITED',
    consentValidUntil: endsIn(3),
    accounts: [{balance: '100.00'}],
  });
  await bankData({
    bankName: 'Example Bank',
    syncedAt: synced,
    syncStatus: 'EXPIRED',
    consentValidUntil: endsIn(3),
    accounts: [
      {
        balance: '100.00',
        transactions: [
          toCategorize('2026-11-02', '-12.00', 'Example Kiosk'),
          toCategorize('2026-11-03', '-8.00', 'Example Bakery'),
          toCategorize('2026-11-04', '-5.00', 'Example Stall'),
        ],
      },
    ],
  });
  await bankData({
    bankName: 'Example Later Bank',
    syncedAt: synced,
    consentValidUntil: endsIn(10),
    accounts: [{balance: '100.00'}],
  });
  await bankData({
    bankName: 'Example Evening Bank',
    syncedAt: synced,
    consentValidUntil: '2026-11-05T19:00:00.000Z',
    accounts: [{balance: '100.00'}],
  });
  const bank = 'https://bank.example.com/authorize';
  await page.route(bank, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Example Bank</h1>'}),
  );
  const started: unknown[] = [];
  await page.route('**/bank-connections/authorize', (route) => {
    started.push(route.request().postDataJSON());
    return route.fulfill({status: 201, json: {authorizationUrl: bank}});
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const needs = home(page).section('Needs you').getByRole('listitem');
  await expect(needs).toHaveText([
    'Reconnect Example BankIts access ended, so it no longer syncsReconnect',
    'Reconnect Example Evening BankIts access ends todayReconnect',
    'Reconnect Sample BankIts access ends in 3 daysReconnect',
    /^3 uncategorized/,
  ]);
  for (const index of [0, 1]) {
    await page.goto('/');
    await needs.nth(index).getByRole('button', {name: 'Reconnect'}).click();
    await expect(page).toHaveURL(bank);
  }
  expect(started).toEqual([
    {aspspName: 'Example Bank', aspspCountry: 'NL'},
    {aspspName: 'Example Evening Bank', aspspCountry: 'NL'},
  ]);
});

const BILL_MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
const monthly = (
  name: string,
  amount: string,
  day: string,
  category: BankTransactionCategory = 'SERVICES',
) => BILL_MONTHS.map((month) => paid(`${month}-${day}`, amount, name, category));
const weekly = (name: string, amount: string, from: string, count: number) =>
  Array.from({length: count}, (_, week) =>
    paid(
      new Date(Date.parse(from) + week * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      amount,
      name,
      'SERVICES',
    ),
  );

async function billsAt(
  bankData: (data: TestBankDataRequest) => Promise<unknown>,
  euro: TestBankTransactionInput[],
  pound: TestBankTransactionInput[] = [],
) {
  const synced = {syncedAt: '2026-11-05T11:00:00.000Z'};
  await bankData({
    ...synced,
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-05',
        transactions: [paid('2026-11-02', '-30.00', 'Example Market', 'GROCERIES'), ...euro],
      },
    ],
  });
  if (pound.length > 0)
    await bankData({
      ...synced,
      bankName: 'Example Abroad Bank',
      accounts: [{currency: 'GBP', transactionsFetchedThrough: '2026-11-05', transactions: pound}],
    });
}

test('due by adds up the late and coming bills in the main currency, and Coming up shows six rows with the late ones as one', async ({
  page,
  bankData,
}) => {
  await billsAt(
    bankData,
    [
      ...monthly('Example Late', '-40.00', '02'),
      ...weekly('Example Weekly', '-10.00', '2026-08-06', 13),
      ...monthly('Example Gym', '-20.50', '06', 'HEALTH'),
      ...monthly('Example Phone', '-15.00', '18'),
      ...monthly('Example Employer', '3000.00', '13', 'INCOME'),
    ],
    monthly('Example Abroad', '-90.00', '07'),
  );
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');

  await expect(home(page).balance.getByText('€106 due by 19 Nov', {exact: true})).toBeVisible();
  const coming = home(page).section('Coming up');
  await expect(coming.getByRole('listitem')).toHaveText([
    '1 late payment',
    'Example WeeklyToday€10.00',
    'Example GymTomorrow€20.50',
    'Example AbroadSat 7 Nov£90.00',
    'Example WeeklyThu 12 Nov€10.00',
    'Example EmployerFri 13 Nov+€3,000.00',
  ]);
  await expect(coming.getByRole('link', {name: '2 more'})).toBeVisible();
});

for (const {bills, coming, due} of [
  {
    bills: {euro: [], pound: monthly('Example Abroad', '-90.00', '07')},
    coming: ['Example AbroadSat 7 Nov£90.00'],
    due: 'Nothing due in EUR by 19 Nov',
  },
  {
    bills: {euro: monthly('Example Phone', '-15.00', '04'), pound: []},
    coming: ['1 late payment'],
    due: '€15 due by 19 Nov',
  },
  {
    bills: {euro: [], pound: monthly('Example Abroad', '-90.00', '04')},
    coming: ['1 late payment'],
    due: 'Nothing due in EUR by 19 Nov',
  },
  {
    bills: {euro: monthly('Example Employer', '3000.00', '04', 'INCOME'), pound: []},
    coming: ['1 late payment'],
    due: 'Nothing due soon',
  },
])
  test(`with Coming up reading ${coming.join(', ')}, the balance reads ${due}`, async ({
    page,
    bankData,
  }) => {
    await billsAt(bankData, bills.euro, bills.pound);
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expect(home(page).section('Coming up').getByRole('listitem')).toHaveText(coming);
    await expect(home(page).balance.getByText(due, {exact: true})).toBeVisible();
  });
