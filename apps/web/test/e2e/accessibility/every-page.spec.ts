import type {Locator, Page} from '@playwright/test';
import type {
  OperatorStats,
  PersonalAccessTokenCreateRequest,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid, withIbans} from '../../data/home-bank-data.data';
import {createOperatorStats} from '../../data/operator.data';
import {withRows} from '../../data/spending-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  createUnverifiedAccount,
  createVerifiedAccount,
  expect,
  logIn,
  test,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {mockApi} from '../../utils/api-mocks';
import {startButton} from '../../utils/demo';
import {expectNoAmounts, hideAmountsElsewhere} from '../../utils/hidden-amounts';
import {expectLoaded} from '../../utils/layout';
import {expectPointers} from '../../utils/mouse-pointer';
import {signInAsOperator} from '../../utils/operator';
import {routerPaths} from '../../utils/router-paths';

type Visit = {url: string; ready: Locator[]};

type PageScan = {
  route: string;
  showing?: string;
  width?: number;
  visit: (page: Page) => Promise<Visit>;
};

async function signUp(page: Page) {
  const account = await createVerifiedAccount(page.request);
  await logIn(page.request, account);
  return account;
}

async function signUpWithHistory(page: Page) {
  const account = await signUp(page);
  await page.clock.setFixedTime(HOME_NOW);
  const response = await page.request.post(`${API_URL}/test-data/bank-connections`, {
    data: withIbans(
      withRows(homeBankData(), {
        ...paid('2026-10-30', '-35.00', 'Example Bookshop', 'SHOPPING'),
        tags: [{name: 'Example trip', color: 'blue'}],
      }),
    ) satisfies TestBankDataRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
  const {bankAccounts} = (await response.json()) as TestBankDataResponse;
  return {account, bankAccountId: bankAccounts[0].id};
}

const withHistory =
  (url: string, ready: (page: Page) => Locator[] = () => []) =>
  async (page: Page): Promise<Visit> => {
    await signUpWithHistory(page);
    return {url, ready: ready(page)};
  };

const signedOut =
  (url: string, ready: (page: Page) => Locator[] = () => []) =>
  (page: Page): Promise<Visit> =>
    Promise.resolve({url, ready: ready(page)});

const PAGES: PageScan[] = [
  {
    route: '/',
    visit: withHistory('/', (page) => [
      page
        .getByRole('region', {name: 'Latest transactions'})
        .getByRole('link', {name: /^Example Housing/}),
    ]),
  },
  {
    route: '/transactions/',
    visit: withHistory('/transactions', (page) => [
      page.getByRole('button', {name: /^Example Housing/}).first(),
    ]),
  },
  {
    route: '/trends/',
    visit: withHistory('/trends?period=2026-10-01', (page) => [
      page.getByRole('region', {name: 'By category'}).getByRole('link').first(),
    ]),
  },
  {
    route: '/trends/categories/$category',
    visit: withHistory('/trends/categories/SHOPPING?span=all', (page) => [
      page
        .getByRole('region', {name: 'Top merchants'})
        .getByRole('link', {name: /^Example Bookshop/}),
      page
        .getByRole('region', {name: 'Transactions'})
        .getByRole('link', {name: /^Example Bookshop/}),
    ]),
  },
  {
    route: '/upcoming/',
    visit: withHistory('/upcoming', (page) => [page.getByRole('group', {name: 'Payment days'})]),
  },
  {
    route: '/accounts/',
    visit: withHistory('/accounts', (page) => [accountsPage(page).accounts.first()]),
  },
  {
    route: '/accounts/',
    showing: ' with an account open',
    visit: async (page) => {
      const {bankAccountId} = await signUpWithHistory(page);
      const accounts = accountsPage(page);
      return {
        url: `/accounts?accountId=${bankAccountId}`,
        ready: [accounts.balanceRange(accounts.panel)],
      };
    },
  },
  {route: '/help', visit: withHistory('/help')},
  {route: '/demo', visit: signedOut('/demo', (page) => [startButton(page)])},
  {
    route: '/demo',
    showing: ' for someone logged in',
    visit: async (page) => {
      await signUp(page);
      return {url: '/demo', ready: [page.getByRole('button', {name: 'Log out and try the demo'})]};
    },
  },
  {
    route: '/settings/',
    width: 390,
    visit: withHistory('/settings', (page) => [page.getByRole('link', {name: 'Preferences'})]),
  },
  {
    route: '/settings/preferences/',
    visit: withHistory('/settings/preferences', (page) => [
      page.getByRole('switch', {name: 'Categorize with AI'}),
    ]),
  },
  {
    route: '/settings/login/',
    visit: async (page) => {
      const account = await signUp(page);
      return {
        url: '/settings/login',
        ready: [
          page.getByText(account.email, {exact: true}),
          page.getByText('This device', {exact: true}),
        ],
      };
    },
  },
  {
    route: '/settings/notifications/',
    visit: withHistory('/settings/notifications', (page) => [
      page.getByText("Notifications aren't available yet."),
      page.getByRole('heading', {name: 'Emails'}),
    ]),
  },
  {
    route: '/settings/data/',
    visit: withHistory('/settings/data', (page) => [
      page.getByRole('button', {name: /^Export all data/}),
    ]),
  },
  {
    route: '/settings/integrations/',
    visit: async (page) => {
      const account = await signUp(page);
      const created = await page.request.post(`${API_URL}/personal-access-tokens`, {
        data: {
          password: account.password,
          name: 'Example token',
        } satisfies PersonalAccessTokenCreateRequest,
        headers: APP_ORIGIN_HEADERS,
      });
      expect(created.status()).toBe(201);
      return {url: '/settings/integrations', ready: [page.getByText('Example token')]};
    },
  },
  {
    route: '/add-data',
    visit: withHistory('/add-data', (page) => [
      page.getByRole('button', {name: /^Connect a bank/}),
    ]),
  },
  {
    route: '/stats/',
    visit: async (page) => {
      await signUp(page);
      await signInAsOperator(page);
      await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
      return {url: '/stats', ready: [page.getByRole('table', {name: 'Counts by source'})]};
    },
  },
  {
    route: '/verify-email',
    visit: async (page) => {
      const account = await createUnverifiedAccount(page.request);
      await logIn(page.request, account);
      return {url: '/verify-email', ready: [page.getByText(account.email)]};
    },
  },
  {route: '/login', visit: signedOut('/login')},
  {route: '/signup', visit: signedOut('/signup')},
  {route: '/reset-password', visit: signedOut('/reset-password')},
  {
    route: '/reminder-off',
    visit: (page) =>
      Promise.resolve({
        url: '/reminder-off#example-code',
        ready: [page.getByRole('button', {name: 'Turn off reminder'})],
      }),
  },
  {route: '/privacy', visit: signedOut('/privacy')},
  {route: '/terms', visit: signedOut('/terms')},
];

const NOT_SCANNED: Record<string, string> = {
  '/settings': 'the parent of every Settings address; scanned with each section',
  '/settings/profile/': 'moves to the tab that holds what the address named',
  '/settings/appearance/': 'moves to Preferences',
  '/settings/categorization/': 'moves to Preferences',
  '/settings/security/': 'moves to Login and security',
  '/import': 'moves to Add data, at the bank picker',
  '/verify-email-change': "sends the link's code and moves to Settings › Login and security",
};

const withoutTrailingSlash = (path: string) => path.replace(/(.)\/$/, '$1');

test('every route is scanned or has a reason not to be', () => {
  const listed = new Set([...PAGES.map(({route}) => route), ...Object.keys(NOT_SCANNED)]);
  const routes = routerPaths();
  expect(
    routes.filter((route) => !listed.has(route)),
    'routes to add to PAGES or NOT_SCANNED',
  ).toEqual([]);
  expect(
    [...listed].filter((route) => !routes.includes(route)),
    'listed routes the router does not have',
  ).toEqual([]);
});

for (const {route, showing = '', width = 1280, visit} of PAGES) {
  test.describe(`${route}${showing}`, () => {
    test.use({timezoneId: 'Europe/Amsterdam', viewport: {width, height: 900}});

    test('has no serious or critical accessibility findings, a hand on every working control, and no amount once another tab hides amounts', async ({
      page,
    }) => {
      const {url, ready} = await visit(page);
      await page.goto(url);

      await expect(page).toHaveURL(
        (address) =>
          withoutTrailingSlash(address.pathname) ===
          withoutTrailingSlash(new URL(url, address).pathname),
      );
      await expect(page.getByRole('heading', {level: 1})).toBeVisible();
      for (const content of ready) await expect(content).toBeVisible();
      await expectLoaded(page);
      await expectAccessible(page);
      await expectPointers(page);
      await hideAmountsElsewhere(page);
      await expectNoAmounts(page);
    });
  });
}

test.describe('quick search open', () => {
  test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1280, height: 900}});

  test('has no serious or critical accessibility findings, and a hand on every working control', async ({
    page,
  }) => {
    await signUpWithHistory(page);
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expectLoaded(page);
    await page.keyboard.press('/');
    const search = page.getByRole('dialog', {name: 'Search', exact: true});
    await expect(search.getByRole('group', {name: 'Recent transactions'})).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.type('s');
    for (const name of ['Pages', 'Merchants', 'Transactions'])
      await expect(search.getByRole('group', {name})).toBeVisible();
    await expectAccessible(page);
    await expectPointers(page);
  });
});
