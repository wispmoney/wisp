import type {TestBankDataRequest} from '@wisp/contracts';

import {
  HOME_NOW,
  homeBankData,
  paid,
  toCategorize,
  waitingToCategorize,
} from '../../data/home-bank-data.data';
import {API_URL, expect, home, sidebar, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {holdRequests} from '../../utils/api-mocks';
import {expectLoaded, expectNoHorizontalOverflow} from '../../utils/layout';

test('Home ignores connections that never finished authorizing', async ({page, bankData}) => {
  await bankData({status: 'PENDING_AUTHORIZATION', syncStatus: 'IDLE', accounts: [{}]});
  await page.goto('/');

  await expect(home(page).emptyStateTitle).toBeVisible();
});

const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const GROCERIES = [
  ['-62.40', '-48.10', '-81.25'],
  ['-55.00', '-51.30', '-77.80'],
  ['-70.15', '-44.60', '-90.05'],
  ['-58.70', '-49.95', '-84.40'],
  ['-66.20', '-53.35', '-79.10'],
  ['-61.85', '-47.70', '-88.65'],
];
async function halfYearAtTwoBanks(bankData: (data: TestBankDataRequest) => Promise<unknown>) {
  await bankData({
    syncedAt: '2026-10-14T09:00:00.000Z',
    accounts: [
      {
        balance: '2184.60',
        transactionsFetchedThrough: '2026-10-14',
        transactions: [
          paid('2026-03-28', '-35.00', 'Example Cafe', 'EATING_OUT'),
          ...USUAL_MONTHS.flatMap((month, index) => [
            paid(`${month}-01`, '-950.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
            paid(`${month}-05`, GROCERIES[index][0], 'Example Market', 'GROCERIES'),
            paid(`${month}-08`, '-32.50', 'Example Cafe', 'EATING_OUT'),
            paid(`${month}-12`, GROCERIES[index][1], 'Example Market', 'GROCERIES'),
            paid(`${month}-20`, GROCERIES[index][2], 'Example Market', 'GROCERIES'),
            paid(`${month}-25`, '2600.00', 'Example Employer', 'INCOME'),
          ]),
          paid('2026-10-01', '-950.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          paid('2026-10-04', '-41.20', 'Example Market', 'GROCERIES'),
          paid('2026-10-08', '-28.90', 'Example Cafe', 'EATING_OUT'),
          paid('2026-10-11', '-64.00', 'Example Shop', 'NEEDS_REVIEW'),
          paid('2026-10-13', '-19.99', 'Example Bookshop', 'NEEDS_REVIEW'),
        ],
      },
    ],
  });
  await bankData({
    bankName: 'Example Savings Bank',
    syncedAt: '2026-10-02T09:00:00.000Z',
    accounts: [
      {
        balance: '5400.00',
        transactionsFetchedThrough: '2026-10-02',
        transactions: [
          paid('2026-09-03', '200.00', 'Example Interest', 'INCOME'),
          paid('2026-10-02', '-15.00', 'Example Fees', 'SERVICES'),
        ],
      },
    ],
  });
}

test.describe('Home', () => {
  test.use({timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({bankData}) => {
    await halfYearAtTwoBanks(bankData);
  });

  test('shows the month against the usual up to the last day every account covers, the dated balance, and what to categorize', async ({
    page,
    freshAccount,
  }) => {
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toHaveText(
      `Good afternoon, ${freshAccount.name.split(' ')[0]}`,
    );

    await expect(home(page).pace.getByText('€965', {exact: true})).toBeVisible();
    await expect(
      home(page).pace.getByText('€15 more than usual by 2 Oct', {exact: true}),
    ).toBeVisible();
    await expect(home(page).balance).toContainText('Balance on 2 Oct');
    await expect(home(page).balance.getByText('€7,585', {exact: true})).toBeVisible();

    const needs = home(page).section('Needs you');
    await expect(needs).toContainText('2 uncategorized');
    await expectAccessible(page);
    await needs.getByRole('link', {name: 'Categorize'}).click();
    await expect(page).toHaveURL(/\/transactions\?uncategorized=true$/);
  });

  test('a month the data has not reached shows no spent figure and says where the data ends', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-11-05T12:00:00.000Z'));
    await page.goto('/');

    await expect(home(page).pace.getByText('—', {exact: true})).toBeVisible();
    await expect(home(page).pace.getByText('Your data ends on 2 Oct', {exact: true})).toBeVisible();
  });

  test('reopening the app lands on Home with its saved figures while they refresh', async ({
    page,
    freshAccount,
  }) => {
    await page.clock.install({time: new Date('2026-10-20T12:00:00.000Z')});
    await page.goto('/');
    await expect(home(page).pace.getByText('€965', {exact: true})).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('wisp-offline-cache')?.includes('spending-pace')),
      )
      .toBe(true);
    await sidebar(page)
      .navigation.getByRole('link', {name: /^Transactions/})
      .click();
    await expect(page).toHaveURL(/\/transactions/);
    await page.goto('about:blank');

    const release = await holdRequests(page, `${API_URL}/**`, {
      when: (request) =>
        ['fetch', 'xhr'].includes(request.resourceType()) &&
        new URL(request.url()).pathname !== '/accounts/me',
    });
    try {
      await page.goto('/');
      await home(page).arrived();
      await expect(page.getByRole('heading', {level: 1})).toHaveText(
        `Good afternoon, ${freshAccount.name.split(' ')[0]}`,
      );
      await expect(home(page).pace.getByText('€965', {exact: true})).toBeVisible();
      await expect(home(page).balance.getByText('€7,585', {exact: true})).toBeVisible();
    } finally {
      release();
    }
  });
});

test.describe('Home on a phone', () => {
  test.use({
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 390, height: 844},
    hasTouch: true,
  });

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(HOME_NOW);
  });

  test('fits the screen, and the balance leaves out a hidden account', async ({page, bankData}) => {
    const data = homeBankData();
    data.accounts.push({name: 'Example Hidden Account', balance: '900.00', hidden: true});
    await bankData(data);
    await page.goto('/');
    await expect(home(page).pace.getByText('€1,200', {exact: true})).toBeVisible();
    await expect(home(page).balance.getByText('€24,300', {exact: true})).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    await expectNoHorizontalOverflow(page);
  });

  test('Needs you says how many transactions wait to be categorized and from which day, opens them, and can be closed', async ({
    page,
    bankData,
  }) => {
    await bankData({
      syncedAt: '2026-11-05T11:00:00.000Z',
      accounts: [
        {
          transactions: [
            toCategorize('2026-11-02', '-12.00', 'Example Kiosk'),
            toCategorize('2026-11-03', '-8.00', 'Example Bakery'),
          ],
        },
      ],
    });
    for (const part of waitingToCategorize()) await bankData(part);
    await page.goto('/');
    const waiting = home(page)
      .section('Needs you')
      .getByRole('listitem')
      .filter({hasText: 'will be categorized'});
    for (const width of [390, 1440]) {
      await page.setViewportSize({width, height: 844});
      await expect(waiting).toContainText('1,240 transactions will be categorized from 3 Dec');
      await expect(waiting).toContainText('You can choose their categories yourself now');
      await expectNoHorizontalOverflow(page);
    }

    await waiting.getByRole('link', {name: 'Show'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
    await page.goBack();
    await waiting.getByRole('button', {name: 'Close'}).click();
    await expect(waiting).toHaveCount(0);
    await page.reload();
    await expect(home(page).section('Needs you')).toBeVisible();
    await expect(waiting).toHaveCount(0);
  });

  test('Needs you offers to choose the category of the one transaction that waits', async ({
    page,
    bankData,
  }) => {
    await bankData({
      syncedAt: '2026-11-05T11:00:00.000Z',
      accounts: [
        {
          transactions: [
            {
              amount: '-1.00',
              bookingDate: '2026-11-04',
              counterpartyName: 'Example Shop',
              categoryStatus: 'PENDING',
              categoryWaitingUntil: '2026-12-03',
            },
          ],
        },
      ],
    });
    await page.goto('/');
    const waiting = home(page)
      .section('Needs you')
      .getByRole('listitem')
      .filter({hasText: 'will be categorized'});
    await expect(waiting).toContainText('1 transaction will be categorized from 3 Dec');
    await expect(waiting).toContainText('You can choose its category yourself now');
  });
});
