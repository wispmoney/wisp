import type {Locator, Page, Route} from '@playwright/test';
import type {
  Account,
  BankConnectionAuthorizationResponse,
  BankLogo,
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {
  HOME_NOW,
  homeBankData,
  paid,
  standingOutHome,
  toCategorize,
} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  home,
  paymentDetails,
  sidebar,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {bankProvider, fulfillJson, holdRequests, mockApi} from '../../utils/api-mocks';
import {runClock} from '../../utils/clock';
import {
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  fingerOn,
  layoutShifts,
  outside,
  roomAroundLetters,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {detail} from '../../utils/upcoming';

const sectionNames = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));

const CATEGORIES = [
  'Housing and utilities€1,200.00',
  'Shopping€480.00',
  'Health and fitness€20.50',
];

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}});

test('shows the month, what needs the owner, what stands out, what is coming up and the latest transactions, each leading to its page', async ({
  page,
  bankData,
}) => {
  const data = standingOutHome();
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

  await expect(home(page).figure).toHaveText('€1,700.50');
  await expect(home(page).delta).toHaveText('€294.33 more than usual Usual €1,406.17');
  await expect(home(page).balance).toContainText('Total balance€24,300.00Updated 5 Nov');
  await expect(home(page).section('Needs you').getByRole('listitem')).toHaveText([
    '3 uncategorized transactionsChoose their categoriesCategorize',
  ]);
  const standsOut = home(page).section('Stands out this month');
  await expect(standsOut.getByRole('listitem')).toHaveText([
    'Shopping is €423 above usual€480 so far · usually €57 by 5 Nov',
    'Example Mobile went up €2.50€15.00 since 14 Oct',
    'New recurring payment: Example Gym€20.50 · first on 20 Oct',
  ]);
  const byCategory = home(page).section('By category');
  await expect(byCategory).toContainText('1 – 5 Nov');
  await expect(byCategory.getByRole('listitem')).toHaveText(CATEGORIES);
  const coming = home(page).section('Coming up');
  await expect(coming.getByRole('listitem')).toHaveText([
    'Example EnergyLate€35.00',
    'Example GymTue 10 Nov€20.50',
    'Example MobileSat 14 Nov€15.00',
  ]);
  const latest = home(page).section('Latest transactions');
  await expect(latest.getByRole('listitem')).toHaveCount(3);
  await expect(latest.getByRole('listitem').first()).toHaveText(
    /3 NovExample Gym.*Health and fitness.*-€20\.50$/,
  );
  await expect
    .poll(() => sectionNames(page))
    .toEqual([
      'Spending',
      'Needs you',
      'Latest transactions',
      'Total balance',
      'By category',
      'Stands out this month',
      'Coming up',
    ]);
  await expectAccessible(page);

  const november = `date=${encodeURIComponent('{"from":"2026-11-01","to":"2026-11-30"}')}`;
  const series = /^\/upcoming\?series=[0-9a-f]{32}$/;
  const mobile = await standsOut
    .getByRole('link', {name: /^Example Mobile went up/})
    .getAttribute('href');
  for (const [link, href] of [
    [home(page).balance.getByRole('link', {name: /^Total balance/}), '/accounts'],
    [standsOut.getByRole('link', {name: /^Shopping is/}), '/trends/categories/SHOPPING?span=month'],
    [standsOut.getByRole('link', {name: /^Example Mobile went up/}), series],
    [standsOut.getByRole('link', {name: /^New recurring payment/}), series],
    [
      byCategory.getByRole('link', {name: /^Shopping/}),
      '/trends/categories/SHOPPING?period=2026-11-01',
    ],
    [coming.getByRole('link', {name: /^Example Energy Late/}), series],
    [coming.getByRole('link', {name: /^Example Mobile/}), mobile!],
    [coming.getByRole('link', {name: '1 more', exact: true}), '/upcoming'],
    [
      latest.getByRole('link', {name: /^Example Gym.*3 Nov/}),
      `/transactions?${november}&transactionId=${idOf('Example Gym', '2026-11-03')}`,
    ],
    [latest.getByRole('link', {name: 'All', exact: true}), `/transactions?${november}`],
  ] as const)
    await expect(link).toHaveAttribute('href', href);
});

test('Total balance lists up to five accounts, then four and a row that adds up the others and opens Accounts, without an amount while one of them has no balance', async ({
  page,
  bankData,
}) => {
  const imported = (name: string, balance?: string) =>
    bankData({statementFiles: true, accounts: [{name, bankName: 'Sample Savings', balance}]});
  await bankData(homeBankData());
  for (const name of ['Second', 'Third', 'Fourth', 'Fifth']) await imported(name, '100.00');
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const {balance} = home(page);
  const rows = balance.getByRole('listitem');
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText(/Fifth.*€100\.00$/);

  await imported('Sixth', '-30.50');
  await page.reload();
  await expect(rows.last()).toHaveText('2 more€69.50');
  await expect(rows).toHaveCount(5);
  await expect(balance).toContainText('€24,669.50');

  await imported('Seventh');
  await page.reload();
  await expect(rows.last()).toHaveText('3 more—');
  await expect(balance).toContainText('€24,669.50');
  await rows.last().getByRole('link').click();
  await expect(page).toHaveURL('/accounts');
  await page.goBack();
  await expect(rows.last().getByRole('link')).toBeFocused();
});

test.describe('with the bank logos mocked', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('Total balance shows each account with its bank’s logo, or its initials without one, and a logo that arrives moves nothing', async ({
    page,
    bankData,
  }) => {
    const logo = 'https://enablebanking.com/brands/NL/Example-Bank/';
    await mockApi<BankLogo>(page, `${API_URL}/bank-connections/aspsps/logos/**`, {url: logo});
    const release = await holdRequests(page, logo, {
      then: (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect width="160" height="40"/></svg>',
        }),
    });
    await bankData(homeBankData());
    await bankData({
      statementFiles: true,
      accounts: [{name: 'Example Card', bankName: 'Sample Savings', balance: '10.00'}],
    });
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');

    const rows = home(page).balance.getByRole('listitem');
    const [synced, imported] = [0, 1].map((index) => rows.nth(index));
    const mark = synced.getByTestId('account-bank-logo');
    const image = mark.locator('img');
    const places = () => Promise.all([synced, imported, mark, synced.getByRole('link')].map(boxOf));
    let before;
    try {
      await expect(rows).toHaveCount(2);
      await expect(imported.getByTestId('account-bank-logo')).toHaveText('SS');
      await expect.poll(() => release.held.length).toBe(1);
      before = await places();
    } finally {
      release();
    }
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    await expect(image).toHaveAttribute('src', logo);
    expect(layoutShifts(before, await places())).toEqual([]);
    for (const row of [synced, imported]) {
      const bank = row.getByTestId('account-bank-logo');
      await expect(bank).toHaveCSS('border-top-width', '0px');
      const [box, name] = await Promise.all([bank, row.getByText(/^Example/)].map(boxOf));
      expect(layoutShifts([31, 31, 10], [box.width, box.height, name.x - box.x - 31])).toEqual([]);
      const radius = await bank.evaluate((element) => getComputedStyle(element).borderRadius);
      expect(parseFloat(radius)).toBeGreaterThan(15);
    }
  });

  for (const [reply, fail] of [
    ['a server error', (route: Route) => route.fulfill({status: 500})],
    ['a refusal of the session', (route: Route) => route.fulfill({status: 401})],
    ['no answer', (route: Route) => route.abort()],
  ] as const)
    test(`${reply} to the read of bank logos leaves Home whole, with the bank's initials`, async ({
      page,
      bankData,
    }) => {
      await bankData(homeBankData());
      await bankData({
        statementFiles: true,
        accounts: [{name: 'Example Card', bankName: 'ING', balance: '10.00'}],
      });
      await page.clock.setFixedTime(HOME_NOW);
      const release = await holdRequests(page, '**/bank-connections/aspsps', {then: fail});
      try {
        await page.goto('/');
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
      } finally {
        release();
      }
      await expect(
        home(page).balance.getByRole('listitem').nth(1).getByTestId('account-bank-logo'),
      ).toHaveText('I');
      await expectLoaded(page.getByRole('main'));
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await expect(page).toHaveURL('/');
      await expect(home(page).figure).toHaveText('€1,200.00');
      expect(await sectionNames(page)).toEqual(
        expect.arrayContaining(['Spending', 'Needs you', 'Latest transactions', 'Total balance']),
      );
    });

  for (const width of [1000, 1440])
    test(`at ${width}px and 150% text, a bank's widest initials stay whole beside the account's name and amount`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await bankData(homeBankData());
      await bankData({
        statementFiles: true,
        accounts: [
          {name: 'Example Joint Household Card', bankName: 'Wide Mwsample', balance: '1234567.89'},
        ],
      });
      await page.clock.setFixedTime(HOME_NOW);
      await page.goto('/');
      const row = home(page).balance.getByRole('listitem').nth(1);
      const mark = row.getByTestId('account-bank-logo');
      await expect(mark).toHaveText('WM');
      await atLargeText(page, async () => {
        expect(await roomAroundLetters(mark)).toBeGreaterThan(1);
        const name = row.getByText('Example Joint Household Card');
        expect(await name.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0);
        expect(await brokenAmounts(page)).toEqual([]);
        expect(await outside(home(page).balance, 'a, li, span')).toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
    });

  test('on a phone, where Home lists no accounts, no bank logos are asked for', async ({
    page,
    bankData,
  }) => {
    await bankData(homeBankData());
    await bankData({
      statementFiles: true,
      accounts: [{name: 'Example Card', bankName: 'ING', balance: '10.00'}],
    });
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width: 390, height: 844});
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/bank-connections/aspsps')) asked.push(request.url());
    });
    await page.goto('/');
    await expect(home(page).figure).toHaveText('€1,200.00');
    await expectLoaded(page.getByRole('main'));
    expect(asked).toEqual([]);
    await page.setViewportSize({width: 1440, height: 1000});
    await expect.poll(() => asked.length).toBeGreaterThan(0);
  });
});

test('a line about a recurring payment opens it, and hiding the payment there takes the line off Home', async ({
  page,
  bankData,
}) => {
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const standsOut = home(page).section('Stands out this month');
  const mobile = standsOut.getByRole('link', {name: /^Example Mobile went up/});
  await mobile.click();
  const details = detail(page);
  await expect(details).toContainText('Example Mobile');
  await details.getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await sidebar(page).link('Home').click();
  await expect(standsOut.getByRole('listitem').last()).toContainText('One-off purchase');
  await expect(mobile).toHaveCount(0);
});

test('a category below its usual reads so, and a month with nothing unusual has no such section', async ({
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
  await expect(latest).toHaveCount(7);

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
  await expect(latest).toHaveCount(10);
  await expect(home(page).section('Stands out this month')).toHaveCount(0);
});

test('while the month has no data yet, Home opens on the month the data runs to, names a bank holding it back, and keeps a bill due after the data ends coming up, not late', async ({
  page,
  bankData,
}) => {
  await bankData(homeBankData({through: '2026-10-28'}));
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');

  const {balance, chart, heldBack, latest, missingDays, countedDays, periodButton, section} =
    home(page);
  await expect(periodButton).toHaveText('October 2026');
  await expect(countedDays).toHaveText('1 – 28 Oct');
  await expect(chart).toHaveAttribute('aria-valuemax', '31');
  await expect(missingDays).toHaveCount(1);
  await expect(chart).toHaveAttribute('aria-valuetext', /^28 October, €/);
  await expect(heldBack).toHaveCount(0);
  await expect(balance).toContainText('€24,300.00Updated 28 Oct');
  await expect(section('Coming up').getByRole('listitem')).toHaveText([
    'Example HousingNo data yet from Example Bank€1,200.00',
  ]);
  await expect(latest).toHaveAccessibleName('Up to 31 Oct');
  await expect(latest.getByRole('listitem')).toHaveCount(14);
  await expect(latest.getByRole('listitem').first()).toContainText('27 Oct');

  await bankData({
    bankName: 'Sample Bank',
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-05',
        transactions: [paid('2024-12-01', '1.00', 'Example Interest', 'INCOME')],
      },
    ],
  });
  await page.reload();
  await expect(heldBack).toHaveText(
    'Example Account Holder has no data after 28 Oct Leave out Example Account Holder',
  );
  await expect(countedDays).toHaveText('1 – 28 Oct');
});

for (const {device, viewport, balanceLinks} of [
  {
    device: 'phone',
    viewport: {width: 390, height: 700},
    balanceLinks: (balance: Locator) => balance,
  },
  {
    device: 'desktop',
    viewport: {width: 1440, height: 700},
    balanceLinks: (balance: Locator) => balance.getByRole('link'),
  },
])
  test(`on a ${device}, Back from every kind of link on Home returns to it, at the same place`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize(viewport);
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expectLoaded(page.getByRole('main'));
    const {balance, section, spending} = home(page);
    expect(
      await page
        .getByRole('main')
        .locator('a:not([data-report-opener])')
        .evaluateAll((links) => links.map((link) => link.textContent)),
    ).toEqual([]);
    for (const [link, url] of [
      [spending.getByRole('link', {name: /^Income/}), /\/transactions\?/],
      [spending.getByRole('link', {name: /^Left over/}), /\/transactions\?/],
      [balanceLinks(balance).first(), /\/accounts$/],
      [balanceLinks(balance).last(), /\/accounts/],
      [section('Needs you').getByRole('link', {name: 'Categorize'}), /\/transactions\?/],
      [section('Stands out this month').getByRole('link').first(), /\/trends\/categories\//],
      [section('Coming up').getByRole('link', {name: /^Example Mobile/}), /\/upcoming\?series=/],
      [section('Latest transactions').getByRole('link', {name: 'All'}), /\/transactions\?date=/],
      [section('Latest transactions').getByRole('link').last(), /\/transactions\?.*transactionId=/],
    ] as const) {
      await link.focus();
      const before = await boxOf(link);
      await link.press('Enter');
      await expect(page).toHaveURL(url);
      await page.goBack();
      await expect(link).toBeFocused();
      await expect.poll(async () => layoutShifts(before, await boxOf(link))).toEqual([]);
    }
  });

test('on a phone, Back from Settings returns to the profile button, also when Settings was reloaded', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expectLoaded(page.getByRole('main'));
  const upcoming = home(page).section('Coming up').getByRole('link').last();
  await upcoming.press('Enter');
  await expect(page).toHaveURL(/upcoming/);
  await page.goBack();
  await expect(upcoming).toBeFocused();

  const profile = page.getByRole('main').getByRole('link', {name: 'Settings'});
  await profile.press('Enter');
  await expect(page).toHaveURL(/settings/);
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Settings'})).toBeVisible();
  await page.goBack();
  await expect(profile).toBeFocused();
});

test('a row opens in a new tab with the modifier key, and Home stays', async ({page, bankData}) => {
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const opened = page.context().waitForEvent('page');
  await home(page)
    .section('Coming up')
    .getByRole('link', {name: /^Example Mobile/})
    .click({modifiers: ['ControlOrMeta']});
  await expect(await opened).toHaveURL(/\/upcoming\?series=/);
  await expect(page).toHaveURL('/');
});

test('sections someone had moved or hidden stand in their usual order, and that setting leaves the device', async ({
  page,
  bankData,
}) => {
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  await expect(home(page).figure).toBeVisible();
  await expectLoaded(page);
  const usual = await sectionNames(page);
  const {id} = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
  const setting = `wisp-home-sections:${id}`;
  await page.evaluate(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({order: ['latest', 'coming', 'standsOut', 'needs'], hidden: ['coming']}),
      ),
    setting,
  );
  await page.reload();
  await expect(home(page).figure).toBeVisible();
  await expectLoaded(page);
  expect(await sectionNames(page)).toEqual(usual);
  expect(await page.evaluate((key) => localStorage.getItem(key), setting)).toBeNull();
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
  await bankProvider(page, bank, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Example Bank</h1>'}),
  );
  const started: unknown[] = [];
  await bankProvider(page, '**/bank-connections/authorize', (route) => {
    started.push(route.request().postDataJSON());
    return fulfillJson<BankConnectionAuthorizationResponse>(route, {authorizationUrl: bank}, 201);
  });
  const release = await holdRequests(page, '**/bank-connections/authorize');
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const needs = home(page).section('Needs you').getByRole('listitem');
  await expect(needs).toHaveText([
    'Reconnect Example BankIts access ended, so it no longer syncsReconnect',
    'Reconnect Example Evening BankIts access ends todayReconnect',
    'Reconnect Sample BankIts access ends in 3 daysReconnect',
    /^3 uncategorized/,
  ]);
  const actions = needs.locator('[data-variant="text"]');
  await expect(actions).toHaveText(['Reconnect', 'Reconnect', 'Reconnect', 'Categorize']);
  await expectLoaded(page);
  const places = async () => {
    const boxes = await Promise.all((await needs.all()).map(boxOf));
    return boxes.flatMap(({y, height}) => [y, height]);
  };
  const before = await places();
  try {
    await actions.first().click();
    await expect(actions.first()).toHaveAccessibleName('Starting…');
    await expect(actions.first()).toBeFocused();
    expect(layoutShifts(before, await places())).toEqual([]);
  } finally {
    release();
  }
  await expect(page).toHaveURL(bank);

  await page.goto('/');
  await actions.nth(1).click();
  await expect(page).toHaveURL(bank);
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

test('Coming up lists each late payment, then the waiting and coming bills in their own currencies, three at most', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-11-05T11:00:00.000Z',
    bankName: 'Example Behind Bank',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-04',
        transactions: monthly('Example Waiting', '-24.00', '04'),
      },
    ],
  });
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

  const coming = home(page).section('Coming up');
  await expect(coming.getByRole('listitem')).toHaveText([
    'Example LateLate€40.00',
    'Example WaitingNo data yet from Example Behind Bank€24.00',
    'Example WeeklyToday€10.00',
  ]);
  await expect(coming.getByRole('link', {name: '6 more'})).toBeVisible();
  await coming.getByRole('link', {name: /^Example Late/}).click();
  await expect(paymentDetails(page).heading('Example Late')).toBeVisible();
});

for (const {name, bills, coming} of [
  {
    name: 'a coming bill in another currency in that currency',
    bills: {euro: [], pound: monthly('Example Abroad', '-90.00', '07')},
    coming: 'Example AbroadSat 7 Nov£90.00',
  },
  {
    name: 'a missed bill as a late payment',
    bills: {euro: monthly('Example Phone', '-15.00', '04'), pound: []},
    coming: 'Example PhoneLate€15.00',
  },
  {
    name: 'a missed bill in another currency as a late payment',
    bills: {euro: [], pound: monthly('Example Abroad', '-90.00', '04')},
    coming: 'Example AbroadLate£90.00',
  },
  {
    name: 'missed income as a late payment',
    bills: {euro: monthly('Example Employer', '3000.00', '04', 'INCOME'), pound: []},
    coming: 'Example EmployerLate+€3,000.00',
  },
])
  test(`Coming up shows ${name}`, async ({page, bankData}) => {
    await billsAt(bankData, bills.euro, bills.pound);
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expect(home(page).section('Coming up').getByRole('listitem')).toHaveText([coming]);
  });

const covering = (bankName: string, through: string, transactions: TestBankTransactionInput[]) => ({
  bankName,
  syncedAt: '2026-11-05T11:00:00.000Z',
  accounts: [{name: `Account at ${bankName}`, transactionsFetchedThrough: through, transactions}],
});

test('a bill past its day names the bank it waits for, and becomes late without a reload once that data arrives', async ({
  page,
  bankData,
}) => {
  const bill = monthly('Example Water', '-24.00', '02');
  const interest = [paid('2026-10-01', '1.00', 'Example Interest', 'INCOME')];
  const furtherAlong = async (behind: {connectionId: string}, data: TestBankDataRequest) => {
    const removed = await page.request.delete(
      `${API_URL}/bank-connections/${behind.connectionId}`,
      {data: {confirmation: 'DELETE'}, headers: APP_ORIGIN_HEADERS},
    );
    expect(removed.ok()).toBe(true);
    return bankData(data);
  };
  const bankA = await bankData(covering('Bank A', '2026-11-01', bill));
  await page.clock.install({time: HOME_NOW});
  await page.goto('/');
  const coming = home(page).section('Coming up').getByRole('listitem');
  await expect(coming).toHaveText(['Example WaterNo data yet from Bank A€24.00']);

  const bankB = await bankData(covering('Bank B', '2026-11-01', interest));
  await furtherAlong(bankA, covering('Bank A', '2026-11-05', bill));
  await page.reload();
  await expect(coming).toHaveText(['Example WaterNo data yet from Bank B€24.00']);

  await furtherAlong(bankB, covering('Bank B', '2026-11-05', interest));
  await runClock(page, 31_000);
  await expect(coming).toHaveText(['Example WaterLate€24.00']);
});

test.describe('on a touch screen', () => {
  test.use({viewport: {width: 390, height: 2400}, hasTouch: true});

  test('holding a payment leaves the browser its own menu', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    await bankData(standingOutHome());
    await page.clock.install({time: HOME_NOW});
    await page.goto('/');
    const row = home(page).latest.getByRole('listitem').first().getByRole('link');
    await expect(row).toBeVisible();
    await expectLoaded(page);
    const {x, y, width, height} = await boxOf(row);
    const finger = await fingerOn(page);
    await finger.down({x: x + width / 2, y: y + height / 2});
    await page.clock.runFor(500);
    const isMenuLetThrough = await row.evaluate((element) =>
      element.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true})),
    );
    expect(isMenuLetThrough).toBe(true);
    await finger.lift();
  });
});
