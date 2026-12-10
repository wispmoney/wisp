import type {BankConnection} from '@wisp/contracts';

import {HOME_USER_AUTH_FILE} from '../../constants/auth.constants';
import {createAccount} from '../../data/account.data';
import {
  HOME_CONNECTION,
  HOME_NOW,
  HOME_REVIEW_COUNTS,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {mockJson} from '../../utils/api-mocks';
import {expectLoaded, expectNoHorizontalOverflow} from '../../utils/layout';

test.describe('Home without banks', () => {
  // The empty Home and the first run from it: `first-run.spec.ts`.
  test('ignores connections that never finished authorizing', async ({
    page,
    homePage,
    freshAccount: _account,
  }) => {
    await mockSyntheticHome(page, {
      connections: [
        {
          ...HOME_CONNECTION,
          id: '00000000-0000-4000-8000-0000000000aa',
          status: 'PENDING_AUTHORIZATION',
          syncStatus: 'IDLE',
          bankAccounts: [],
        },
      ],
    });
    await page.goto('/');

    await expect(homePage.emptyStateTitle).toBeVisible();
  });
});

test.describe('Home', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
  });

  test('shows the month against the usual pace up to the last synced day, how far the data runs, and what to categorize', async ({
    page,
    homePage,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Good afternoon, Alex');

    // The bank last synced on 14 October; the savings file runs to 2 October.
    await expect(homePage.paceFigure).toHaveText('€1,119');
    await expect(homePage.paceCard.getByTestId('pace-up-to')).toHaveText(
      'spent in October, up to 14 Oct',
    );
    // April to September, each added up to the 14th, average €1,094.05.
    await expect(homePage.paceCard.getByTestId('pace-comparison')).toHaveText(
      '€25 over your usual pace',
    );
    await expect(homePage.paceCard).toContainText('Usual month€1,178');

    const data = homePage.card('Your data');
    await expect(data).toContainText('Your data runs up to 14 Oct');
    await expect(data).toContainText('Savings');
    // Both accounts cover 21 September to 2 October, the bank alone up to 14 October, nothing after.
    await expect(data.getByTestId('coverage-strip')).toHaveAccessibleName(
      'The last 30 days: 12 covered by every account, 12 by some, 6 by none',
    );

    await expect(homePage.accountsTotal).toHaveText('€7,584.60');

    const toDo = homePage.card('To do');
    await expect(toDo).toContainText('2 uncategorized');
    await expectAccessible(page);
    await toDo.getByRole('link', {name: 'Categorize'}).click();
    await expect(page).toHaveURL(/\/transactions\?uncategorized=true$/);
  });

  test('keeps hidden and reordered cards on this device', async ({page, homePage}) => {
    await page.goto('/');
    await expect(homePage.paceFigure).toBeVisible();
    await page.getByRole('button', {name: 'Customize'}).click();
    await homePage.card('Accounts').getByRole('button', {name: 'Move Accounts up'}).click();
    await homePage
      .card('Recent transactions')
      .getByRole('button', {name: 'Hide Recent transactions'})
      .click();
    await expect(homePage.card('Recent transactions')).toHaveCount(0);
    await expect(page.getByRole('region', {name: 'Customize Home'})).toContainText(
      'Show Recent transactions',
    );
    await page.getByRole('button', {name: 'Done'}).click();

    await page.reload();
    await expect(homePage.paceFigure).toBeVisible();
    await expect(homePage.card('Recent transactions')).toHaveCount(0);
    const main = page.getByRole('main').getByRole('region');
    await expect(main.first()).toHaveAccessibleName('Spending pace');
    await expect(main.nth(1)).toHaveAccessibleName('Accounts');
    await expect(main.nth(2)).toHaveAccessibleName('Top categories this month');

    await page.getByRole('button', {name: 'Customize'}).click();
    await page.getByRole('button', {name: 'Show Recent transactions'}).click();
    await expect(homePage.card('Recent transactions')).toBeVisible();
  });
});

test.describe('Home on reopen', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('reopening the app lands on Home with its saved figures while they refresh', async ({
    page,
    homePage,
  }) => {
    // A running clock: saving for offline use waits a second between saves.
    await page.clock.install({time: new Date('2026-10-20T12:00:00.000Z')});
    await page.goto('/');
    await expect(homePage.paceFigure).toHaveText('€1,119');
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('wisp-offline-cache')?.includes('spending-pace')),
      )
      .toBe(true);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Transactions'})
      .click();
    await expect(page).toHaveURL(/\/transactions/);
    await page.goto('about:blank');

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    // The saved account decides nothing until Wisp confirms it; every other read waits.
    await page.route(`${API_URL}/**`, async (route) => {
      const {pathname} = new URL(route.request().url());
      if (['fetch', 'xhr'].includes(route.request().resourceType()) && pathname !== '/accounts/me')
        await held;
      await route.fallback();
    });
    try {
      await page.goto('/');
      await homePage.expectToBeOnPage();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Good afternoon, Alex');
      await expect(homePage.paceFigure).toHaveText('€1,119');
      await expect(homePage.accountsTotal).toHaveText('€7,584.60');
    } finally {
      release();
    }
  });
});

test.describe('Home navigation badges', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('Transactions counts what is uncategorized and Accounts flags a bank to reconnect', async ({
    page,
    homePage,
  }) => {
    const expired: BankConnection = {
      ...HOME_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000c2',
      aspspName: 'Sample Bank',
      status: 'EXPIRED',
      syncStatus: 'EXPIRED',
    };
    await mockSyntheticHome(page, {connections: [HOME_CONNECTION, expired]});
    await page.goto('/');

    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    // Two the AI could not place and one failed; the five still categorizing are not counted.
    const transactions = primary.getByRole('link', {name: 'Transactions, 3 uncategorized'});
    await expect(transactions.getByText('3', {exact: true})).toBeVisible();
    await expect(
      primary.getByRole('link', {name: 'Accounts, a bank needs attention'}),
    ).toBeVisible();
    // A retained expired bank still counts towards the totals.
    await expect(homePage.accountsTotal).toHaveText('€48,600.00');

    await transactions.click();
    await expect(page).toHaveURL(/\/transactions/);
  });

  test('without bank sync, a bank left from before flags nothing and its account shows how far it runs', async ({
    page,
    homePage,
  }) => {
    const leftover: BankConnection = {
      ...HOME_CONNECTION,
      status: 'EXPIRED',
      syncStatus: 'EXPIRED',
      lastSuccessfulSyncAt: '2025-10-14T09:00:00.000Z',
    };
    await mockSyntheticHome(page, {connections: [leftover]});
    // Its data runs to its last sync's day: an account shows its own last covered day.
    await mockJson(page, '**/bank-connections/coverage?**', {
      from: '2026-10-07',
      to: '2026-11-05',
      lastCoveredDay: '2025-10-14',
      accounts: [
        {
          bankAccountId: leftover.bankAccounts[0].id,
          source: 'sync',
          coveredThrough: '2025-10-14',
          ranges: [],
        },
      ],
    });
    await mockJson(page, '**/accounts/me', createAccount({bankSyncEnabled: false}));
    await page.goto('/');

    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(primary.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expect(primary.getByRole('link', {name: /attention|reconnecting/})).toHaveCount(0);
    const accounts = page.getByRole('main').getByRole('region', {name: 'Accounts', exact: true});
    await expect(accounts).toContainText('Up to 14 Oct 2025');
    await expect(accounts).not.toContainText(/Access|Synced|sync/);
    await expect(homePage.accountsTotal).toHaveText('€24,300.00');
  });

  const consentEndingIn = (id: string, days: number): BankConnection => ({
    ...HOME_CONNECTION,
    id,
    consentValidUntil: new Date(HOME_NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString(),
  });
  const expired: BankConnection = {
    ...HOME_CONNECTION,
    id: '00000000-0000-4000-8000-0000000000c9',
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
  };

  test('Accounts flags a bank whose consent ends within a week, and its row asks to reconnect', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {
      connections: [consentEndingIn('00000000-0000-4000-8000-0000000000c3', 3)],
    });
    await mockJson(page, '**/bank-connections/aspsps', []);
    await page.goto('/');
    const connections = page
      .getByRole('navigation', {name: 'Primary'})
      .first()
      .getByRole('link', {name: 'Accounts, a bank needs reconnecting soon'});
    await expect(connections).toBeVisible();

    await connections.click();
    await expect(page).toHaveURL(/\/accounts$/);
    const notice = page.getByTestId('bank-problem');
    await expect(notice).toContainText('Access ends in 3 days · reconnect to keep syncing');
  });

  test('a bank with a sync problem whose consent ends soon leads with reconnecting', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {
      connections: [
        {...consentEndingIn('00000000-0000-4000-8000-0000000000ca', 3), syncStatus: 'RATE_LIMITED'},
      ],
    });
    await mockJson(page, '**/bank-connections/aspsps', []);
    await page.goto('/accounts');
    const notice = page.getByTestId('bank-problem');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('Access ends in 3 days');
  });

  for (const {name, connections, label} of [
    {
      name: 'consent ending in 10 days carries no badge',
      connections: [consentEndingIn('00000000-0000-4000-8000-0000000000c4', 10)],
      label: 'Accounts',
    },
    {
      name: 'several banks ending soon read as a count',
      connections: [
        consentEndingIn('00000000-0000-4000-8000-0000000000c5', 1),
        consentEndingIn('00000000-0000-4000-8000-0000000000c6', 6),
      ],
      label: 'Accounts, 2 banks need reconnecting soon',
    },
    {
      name: 'a bank with a sync problem whose consent also ends soon is named for both',
      connections: [
        {
          ...consentEndingIn('00000000-0000-4000-8000-0000000000c8', 3),
          syncStatus: 'RATE_LIMITED' as const,
          lastSuccessfulSyncAt: '2026-11-03T11:00:00.000Z',
        },
      ],
      label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    },
    {
      name: 'a broken bank and one ending soon are named together',
      connections: [expired, consentEndingIn('00000000-0000-4000-8000-0000000000c7', 3)],
      label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    },
  ]) {
    test(`Accounts badge: ${name}`, async ({page}) => {
      await mockSyntheticHome(page, {connections});
      await page.goto('/');
      const link = page
        .getByRole('navigation', {name: 'Primary'})
        .first()
        .getByRole('link', {name: label, exact: true});
      await expect(link).toBeVisible();
      await expect(link.locator('i')).toHaveCount(label === 'Accounts' ? 0 : 1);
    });
  }

  test('without anything to categorize or reconnect, the tabs carry no badge and To do steps aside', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page, {
      reviewCounts: {
        needsReview: 0,
        categorizationFailed: 0,
        categorizing: 4,
        missingBaseAmount: 2,
        uncategorized: 0,
        waiting: 0,
        waitingUntil: null,
        waitingLast: null,
      },
    });
    await page.goto('/');
    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(homePage.paceFigure).toBeVisible();
    await expect(homePage.card('Your data')).toBeVisible();
    await expect(homePage.card('To do')).toHaveCount(0);
    await expect(primary.getByRole('link', {name: 'Transactions', exact: true})).toHaveText(
      'Transactions',
    );
    await expect(primary.getByRole('link', {name: 'Accounts', exact: true})).toBeVisible();
  });

  test('the phone tab bar carries the same badges', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockSyntheticHome(page, {
      connections: [{...HOME_CONNECTION, status: 'EXPIRED', syncStatus: 'EXPIRED'}],
    });
    await page.goto('/');
    const tabs = page.getByRole('navigation', {name: 'Primary'}).last();
    await expect(tabs.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expect(tabs.getByRole('link', {name: 'Accounts, a bank needs attention'})).toBeVisible();
  });
});

test.describe('Home on a phone', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 390, height: 844},
  });

  test('fits the screen, and Accounts leaves out a hidden account and an all-clear sync line', async ({
    page,
    homePage,
  }) => {
    const hidden = {
      ...HOME_CONNECTION.bankAccounts[0],
      id: '00000000-0000-4000-8000-0000000000a9',
      name: 'Example Hidden Account',
      currentBalanceAmount: '900.00',
      currentBalanceInBaseCurrency: '900.00',
      isHidden: true,
    };
    await mockSyntheticHome(page, {
      connections: [{...HOME_CONNECTION, bankAccounts: [...HOME_CONNECTION.bankAccounts, hidden]}],
    });
    await page.goto('/');
    await expect(homePage.paceFigure).toHaveText('€1,200');
    await expect(homePage.accountsTotal).toHaveText('€24,300.00');
    await expect(homePage.card('Accounts')).toContainText('1 account');
    await expect(homePage.card('Accounts')).not.toContainText('Example Hidden Account');
    await expect(homePage.card('Accounts').getByText(/^Synced/)).toBeHidden();
    await expectLoaded(page.getByRole('main'));
    await expectNoHorizontalOverflow(page);

    await page.setViewportSize({width: 768, height: 1024});
    await expect(homePage.card('Accounts').getByText(/^Synced/)).toBeVisible();
  });

  test('To do says how many transactions wait to be categorized and from which day, opens them, and can be closed', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page, {
      reviewCounts: {
        ...HOME_REVIEW_COUNTS,
        waiting: 1240,
        waitingUntil: '2026-12-03',
        waitingLast: '2026-12-28',
      },
    });
    await page.goto('/');
    const waiting = homePage.card('To do').getByTestId('to-do-waiting');
    for (const width of [390, 1440]) {
      await page.setViewportSize({width, height: 844});
      await expect(waiting.getByTestId('to-do-title')).toHaveText(
        '1,240 transactions will be categorized from 3 Dec',
      );
      await expect(waiting.getByTestId('to-do-detail')).toHaveText(
        'You can set categories yourself meanwhile',
      );
      await expectNoHorizontalOverflow(page);
    }

    await waiting.getByRole('link', {name: 'Show'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
    await page.goBack();
    await waiting.getByRole('button', {name: 'Close'}).click();
    await expect(waiting).toHaveCount(0);
    await page.reload();
    await expect(homePage.card('To do')).toBeVisible();
    await expect(waiting).toHaveCount(0);
  });
});
