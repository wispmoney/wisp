import type {Locator, Page} from '@playwright/test';
import type {BankConnection, PersonalAccessToken, TagWithCount} from '@wisp/contracts';
import {readFileSync} from 'node:fs';

import {
  RECURRING_USER_AUTH_FILE,
  UNVERIFIED_USER_AUTH_FILE,
  VERIFIED_USER_AUTH_FILE,
} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {createOperatorStats} from '../../data/operator.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {mockApi, mockJson} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {signInAsOperator} from '../../utils/operator';

type Visitor = 'signed out' | 'seeded owner' | 'recurring owner' | 'unverified' | 'operator';

type PageScan = {
  /** The route's full path as the router lists it. */
  route: string;
  visitor: Visitor;
  /** The address to open, when it differs from the route: real seeded values for its parameters. */
  open?: string | ((page: Page) => Promise<string>);
  /** A width at which the route shows its own page rather than moving to another. */
  width?: number;
  /** Mocks for what the seed can't hold. */
  mock?: (page: Page) => Promise<unknown>;
  /** Content shown only once the page's data has loaded, so a pending, failed or empty read can't be scanned. */
  ready?: (page: Page) => Locator | Locator[];
};

const PAGES: PageScan[] = [
  {
    route: '/',
    visitor: 'seeded owner',
    ready: (page) =>
      page
        .getByRole('region', {name: 'Recent transactions'})
        .getByRole('link', {name: /^Coffee shop/}),
  },
  {
    route: '/transactions/',
    visitor: 'seeded owner',
    ready: (page) => page.getByRole('button', {name: /^Coffee shop/}),
  },
  {
    route: '/insights/',
    visitor: 'seeded owner',
    open: '/insights?period=all',
    ready: (page) => page.getByRole('link', {name: /^August 2026: in €100/}),
  },
  {
    route: '/insights/months/$month',
    visitor: 'seeded owner',
    open: '/insights/months/2026-08',
    ready: (page) => page.getByText('32% of income'),
  },
  {
    route: '/insights/categories/$category',
    visitor: 'seeded owner',
    open: '/insights/categories/SHOPPING?period=all',
    ready: (page) => page.getByRole('link', {name: /^August 2026/}),
  },
  {
    route: '/recurring/',
    visitor: 'recurring owner',
    ready: (page) => page.getByRole('radiogroup', {name: 'Show this month as'}),
  },
  {
    route: '/accounts/',
    visitor: 'seeded owner',
    ready: (page) => page.getByRole('button', {name: /^Daily spending/}),
  },
  {
    // An account's link opens it in the panel beside Accounts.
    route: '/accounts/$accountId',
    visitor: 'seeded owner',
    open: firstAccountPage,
    ready: (page) =>
      page.getByTestId('account-panel').getByRole('table', {name: /^Balance at each month end/}),
  },
  {route: '/help', visitor: 'seeded owner'},
  {
    route: '/settings/',
    visitor: 'seeded owner',
    width: 390,
    ready: (page) => page.getByRole('link', {name: 'Profile'}),
  },
  {
    route: '/settings/profile/',
    visitor: 'seeded owner',
    ready: (page) => page.getByRole('button', {name: /^Email verified@test.com/}),
  },
  {
    route: '/settings/security/',
    visitor: 'seeded owner',
    ready: (page) => page.getByRole('button', {name: /This device/}),
  },
  {route: '/settings/appearance/', visitor: 'seeded owner'},
  {
    route: '/settings/notifications/',
    visitor: 'seeded owner',
    ready: (page) => [
      page.getByText("This server isn't set up to send notifications."),
      page.getByText('Security emails'),
    ],
  },
  {
    route: '/settings/categories/',
    visitor: 'seeded owner',
    ready: (page) =>
      page
        .getByRole('region', {name: 'Transactions per category'})
        .getByRole('listitem')
        .filter({hasText: /^Shopping\s*\d+$/}),
  },
  {
    route: '/settings/tags/',
    visitor: 'seeded owner',
    mock: (page) =>
      mockJson(page, `${API_URL}/tags`, [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          name: 'Example trip',
          color: 'blue',
          transactionCount: 3,
        },
      ] satisfies TagWithCount[]),
    ready: (page) => page.getByText('Example trip'),
  },
  {
    route: '/settings/data/',
    visitor: 'seeded owner',
    ready: (page) => page.getByRole('button', {name: /^Export all data/}),
  },
  {
    route: '/settings/integrations/',
    visitor: 'seeded owner',
    mock: (page) =>
      mockJson(page, `${API_URL}/personal-access-tokens`, [
        {
          id: '00000000-0000-4000-8000-0000000000b1',
          name: 'Example token',
          prefix: 'wisp_exam',
          scopes: ['read'],
          createdAt: '2026-08-01T10:00:00.000Z',
          lastUsedAt: null,
          expiresAt: null,
        },
      ] satisfies PersonalAccessToken[]),
    ready: (page) => page.getByText('Example token'),
  },
  {
    route: '/stats/',
    visitor: 'operator',
    mock: mockOperator,
    ready: (page) => page.getByRole('table', {name: 'Counts by source'}),
  },
  {
    route: '/verify-email',
    visitor: 'unverified',
    ready: (page) => page.getByText('unverified@test.com'),
  },
  {route: '/login', visitor: 'signed out'},
  {route: '/signup', visitor: 'signed out'},
  {route: '/reset-password', visitor: 'signed out'},
  {
    route: '/reminder-off',
    visitor: 'signed out',
    open: '/reminder-off#example-code',
    mock: (page) =>
      page.route(`${API_URL}/import-reminders/unsubscribe`, (route) =>
        route.fulfill({status: 204}),
      ),
    ready: (page) => page.getByText(/^The reminder is off/),
  },
  {route: '/privacy', visitor: 'signed out'},
  {route: '/terms', visitor: 'signed out'},
];

const NOT_SCANNED: Record<string, string> = {
  '/settings':
    'the parent of every Settings address, which opens Settings over a page; scanned with each section',
  '/settings/account/': 'moves to Settings › Profile',
  '/bank-connections/': 'moves to Accounts',
  '/bank-transactions/': 'moves to Transactions',
  '/verify-email-change': "sends the link's code and moves to Settings › Profile",
};

const STORAGE_STATE: Record<Visitor, string | {cookies: []; origins: []}> = {
  'seeded owner': VERIFIED_USER_AUTH_FILE,
  'recurring owner': RECURRING_USER_AUTH_FILE,
  unverified: UNVERIFIED_USER_AUTH_FILE,
  'signed out': {cookies: [], origins: []},
  operator: {cookies: [], origins: []},
};

const withoutTrailingSlash = (path: string) => path.replace(/(.)\/$/, '$1');

async function mockOperator(page: Page) {
  await signInAsOperator(page);
  await mockApi(page, '**/operator/stats', createOperatorStats());
}

async function firstAccountPage(page: Page) {
  const response = await page.request.get(`${API_URL}/bank-connections`);
  expect(response.status()).toBe(200);
  const [connection] = (await response.json()) as BankConnection[];
  return `/accounts/${connection.bankAccounts[0].id}`;
}

// Git ignores the route tree; the web server's `npm run build` generates it before any spec runs.
function routerPaths() {
  const tree = readFileSync(`${import.meta.dirname}/../../../src/routeTree.gen.ts`, 'utf8');
  const block = /export interface FileRoutesByFullPath \{([^}]*)\}/.exec(tree);
  expect(block, 'FileRoutesByFullPath in src/routeTree.gen.ts').not.toBeNull();
  return [...block![1].matchAll(/^\s*'([^']+)':/gm)].map(([, path]) => path);
}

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

for (const {route, visitor, open, width, mock, ready} of PAGES) {
  test.describe(`${route} for the ${visitor}`, () => {
    test.use({
      storageState: STORAGE_STATE[visitor],
      timezoneId: 'Europe/Amsterdam',
      ...(width && {viewport: {width, height: 900}}),
    });

    test('has no serious or critical accessibility findings', async ({page}) => {
      // The seeded owner's months stay inside the default periods and the monthly bars.
      if (visitor === 'seeded owner') await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
      await mock?.(page);
      const url =
        typeof open === 'function' ? await open(page) : (open ?? withoutTrailingSlash(route));
      await page.goto(url);

      // A redirect to another page, such as the login page, would scan that page instead.
      await expect(page).toHaveURL(
        (address) =>
          withoutTrailingSlash(address.pathname) ===
          withoutTrailingSlash(new URL(url, address).pathname),
      );
      await expect(page.getByRole('heading', {level: 1})).toBeVisible();
      for (const content of [ready?.(page) ?? []].flat()) await expect(content).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectLoaded(page);
      await expectAccessible(page);
    });
  });
}
