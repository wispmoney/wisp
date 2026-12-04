import type {Page} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';
import {readFileSync} from 'node:fs';

import {UNVERIFIED_USER_AUTH_FILE, VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {createOperatorStats} from '../../data/operator.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {mockApi} from '../../utils/api-mocks';
import {expectLoaded} from '../../utils/layout';
import {signInAsOperator} from '../../utils/operator';

type Visitor = 'signed out' | 'seeded owner' | 'unverified' | 'operator';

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
};

const PAGES: PageScan[] = [
  {route: '/', visitor: 'seeded owner'},
  {route: '/transactions/', visitor: 'seeded owner'},
  {route: '/insights/', visitor: 'seeded owner', open: '/insights?period=all'},
  {route: '/insights/months/$month', visitor: 'seeded owner', open: '/insights/months/2026-08'},
  {
    route: '/insights/categories/$category',
    visitor: 'seeded owner',
    open: '/insights/categories/SHOPPING?period=all',
  },
  {route: '/recurring/', visitor: 'seeded owner'},
  {route: '/accounts/', visitor: 'seeded owner'},
  {route: '/accounts/$accountId', visitor: 'seeded owner', open: firstAccountPage},
  {route: '/help', visitor: 'seeded owner'},
  {route: '/settings/', visitor: 'seeded owner', width: 390},
  {route: '/settings/profile/', visitor: 'seeded owner'},
  {route: '/settings/security/', visitor: 'seeded owner'},
  {route: '/settings/appearance/', visitor: 'seeded owner'},
  {route: '/settings/notifications/', visitor: 'seeded owner'},
  {route: '/settings/categories/', visitor: 'seeded owner'},
  {route: '/settings/tags/', visitor: 'seeded owner'},
  {route: '/settings/data/', visitor: 'seeded owner'},
  {route: '/settings/integrations/', visitor: 'seeded owner'},
  {route: '/stats/', visitor: 'operator', mock: mockOperator},
  {route: '/verify-email', visitor: 'unverified'},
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
  },
  {route: '/privacy', visitor: 'signed out'},
  {route: '/terms', visitor: 'signed out'},
];

const NOT_SCANNED: Record<string, string> = {
  '/settings': 'the layout around every Settings page, scanned with each of them',
  '/settings/account/': 'moves to Settings › Profile',
  '/bank-connections/': 'moves to Accounts',
  '/bank-transactions/': 'moves to Transactions',
  '/verify-email-change': "sends the link's code and moves to Settings › Profile",
};

const STORAGE_STATE: Record<Visitor, string | {cookies: []; origins: []}> = {
  'seeded owner': VERIFIED_USER_AUTH_FILE,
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

/** The router's full paths, from the route tree the build generates from `src/routes`. */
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

for (const {route, visitor, open, width, mock} of PAGES) {
  test.describe(`${route} for the ${visitor}`, () => {
    test.use({
      storageState: STORAGE_STATE[visitor],
      ...(width && {viewport: {width, height: 900}}),
    });

    test('has no serious or critical accessibility findings', async ({page}) => {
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
      // Some pages show nothing while a read is pending, with no busy marker to wait for.
      await page.waitForLoadState('networkidle');
      await expectLoaded(page);
      await expectAccessible(page);
    });
  });
}
