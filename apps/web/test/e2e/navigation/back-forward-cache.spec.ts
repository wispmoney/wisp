import type {BrowserContext, Page} from '@playwright/test';
import type {Account, BankConnection} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, expect, mockDefaultApi, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {
  fulfillJson,
  mockBankConnections,
  mockBankRefresh,
  mockJson,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {documentRequests} from '../../utils/documents';

const profilePath = '/settings/profile';
const elsewhere = 'https://elsewhere.example/';
const RESTORES_KEY = 'e2e:back-forward-restores';

const firstAccount = createAccount();
const secondAccount = createAccount({
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Second Owner',
  email: 'second@example.com',
});
const firstBankAccount = 'First owner account';
const secondBankAccount = 'Second owner account';
const firstConnection: BankConnection = {
  ...MOCK_CONNECTION,
  bankAccounts: [{...MOCK_CONNECTION.bankAccounts[0], details: firstBankAccount}],
};
const secondConnection: BankConnection = {
  ...MOCK_CONNECTION,
  id: '00000000-0000-4000-8000-000000000196',
  bankAccounts: [
    {
      ...MOCK_CONNECTION.bankAccounts[0],
      id: '00000000-0000-4000-8000-000000000197',
      details: secondBankAccount,
    },
  ],
};

async function mockSession(context: BrowserContext) {
  const session: {account: Account | null} = {account: firstAccount};
  await context.route(
    (url) => url.origin === API_URL && url.pathname === '/accounts/me',
    (route) =>
      session.account
        ? fulfillJson(route, session.account)
        : fulfillJson(route, {message: 'Unauthorized'}, 401),
  );
  // Added once the page has loaded, so it runs after Wisp's own pageshow listener on the same event.
  await context.addInitScript((key) => {
    window.addEventListener('load', () => {
      window.addEventListener('pageshow', (event) => {
        if (!event.persisted) return;
        const restores = JSON.parse(sessionStorage.getItem(key) ?? '[]') as string[];
        restores.push(getComputedStyle(document.documentElement).visibility);
        sessionStorage.setItem(key, JSON.stringify(restores));
      });
    });
  }, RESTORES_KEY);
  return session;
}

/** Only the chrome project lets the browser restore a page; the others load it again on Back. */
async function expectRestoredHiddenByChrome(page: Page) {
  const restores = await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY);
  expect(JSON.parse(restores ?? '[]')).toEqual(
    test.info().project.name === 'chrome' ? ['hidden'] : [],
  );
}

async function openProfile(page: Page, account: Account) {
  await page.goto(profilePath);
  await expect(page.getByTestId('edit-name-button')).toContainText(account.name);
}

async function leaveWisp(page: Page) {
  await page.route(elsewhere, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Another site</h1>'}),
  );
  await page.goto(elsewhere);
  await expect(page.getByRole('heading', {name: 'Another site'})).toBeVisible();
}

test.use({
  storageState: {cookies: [], origins: []},
  serviceWorkers: 'block',
});

test('Back to Wisp loads it again as the account signed in now, leaving its other tabs alone', async ({
  context,
  page,
}) => {
  const session = await mockSession(context);
  const documents = documentRequests(page);
  await openProfile(page, firstAccount);
  await leaveWisp(page);

  session.account = secondAccount;
  const otherTab = await context.newPage();
  await mockDefaultApi(otherTab);
  await openProfile(otherTab, secondAccount);

  await page.goBack({waitUntil: 'commit'});
  await expect(page.getByTestId('edit-name-button')).toContainText(secondAccount.name);
  await expect(page.getByText(firstAccount.name)).toHaveCount(0);
  expect(documents).toEqual([profilePath, '/', profilePath]);
  await expectRestoredHiddenByChrome(page);

  await otherTab.bringToFront();
  await expect(otherTab).toHaveURL(profilePath);
  await expect(otherTab.getByTestId('edit-name-button')).toContainText(secondAccount.name);
});

test('Back to Wisp as another account never shows the data saved for the account it left', async ({
  context,
  page,
}) => {
  const session = await mockSession(context);
  let releaseSecond!: () => void;
  const secondHeld = new Promise<void>((resolve) => (releaseSecond = resolve));
  await mockBankConnections(page, () =>
    session.account?.id === secondAccount.id ? [secondConnection] : [firstConnection],
  );
  await mockBankRefresh(page);
  await mockJson(page, '**/bank-connections/aspsps', []);
  await routeBankConnectionsApi(page, async (route) => {
    if (session.account?.id === secondAccount.id) await secondHeld;
    await route.fallback();
  });

  await page.goto('/accounts');
  await expect(page.getByText(firstBankAccount)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache') ?? ''))
    .toContain(firstBankAccount);
  await leaveWisp(page);
  const afterLeaving: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === API_URL) afterLeaving.push(`${request.method()} ${url.pathname}`);
    else if (request.isNavigationRequest()) afterLeaving.push(`document ${url.pathname}`);
  });

  session.account = secondAccount;
  const askingForSecond = page.waitForRequest(
    (request) => request.resourceType() === 'fetch' && request.url().endsWith('/bank-connections'),
  );
  try {
    await page.goBack({waitUntil: 'commit'});
    await askingForSecond;
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  } finally {
    releaseSecond();
  }
  await expect(page.getByText(secondBankAccount)).toBeVisible();
  await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  expect(afterLeaving[0]).toBe('document /accounts');
  await expectRestoredHiddenByChrome(page);
  // Settings' Profile names the account now signed in.
  await new HomePage(page).openProfile();
  await expect(page.getByTestId('edit-name-button')).toContainText(secondAccount.name);
  await expect(page.getByTestId('current-account-email')).toHaveText(secondAccount.email);
});

test('Back to Wisp after its session ended opens login', async ({context, page}) => {
  const session = await mockSession(context);
  await openProfile(page, firstAccount);
  await leaveWisp(page);

  session.account = null;
  await page.goBack({waitUntil: 'commit'});
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(firstAccount.name)).toHaveCount(0);
  await expectRestoredHiddenByChrome(page);
});

test('a page kept for Back leaves the saved data other tabs use alone', async ({context, page}) => {
  await mockSession(context);
  const otherTab = await context.newPage();
  await mockDefaultApi(otherTab);
  await openProfile(otherTab, firstAccount);
  await openProfile(page, firstAccount);
  const documents = documentRequests(page);

  // A page frozen in the back-forward cache can be handed storage events it missed when restored.
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    window.dispatchEvent(new StorageEvent('storage', {key: 'wisp-offline-cache', newValue: null}));
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  });

  await expect.poll(() => documents).toEqual([profilePath]);
  await expect(page.getByTestId('edit-name-button')).toContainText(firstAccount.name);
  await otherTab.bringToFront();
  await expect(otherTab).toHaveURL(profilePath);
  await expect(otherTab.getByTestId('edit-name-button')).toContainText(firstAccount.name);
  expect(await otherTab.evaluate(() => localStorage.getItem('wisp-offline-cache'))).not.toBeNull();
});

for (const {failure, retryWithin} of [
  // A page that found Wisp unreachable checks again every 10 seconds.
  {failure: 'unreachable', retryWithin: 15_000},
  // Wisp answered, so the page stays online and only the restore retries the logout.
  {failure: 'answering with an error', retryWithin: 5_000},
] as const) {
  test(`a restored page finishes a logout the browser could not save, sent while Wisp was ${failure}`, async ({
    context,
    page,
  }) => {
    test.skip(
      test.info().project.name !== 'chrome',
      'Only a page the browser restores still holds a logout kept in memory.',
    );
    test.setTimeout(30_000);
    const session = await mockSession(context);
    let reachable = false;
    let logouts = 0;
    const isApi = (path: string) => (url: URL) => url.origin === API_URL && url.pathname === path;
    await context.route(isApi('/health'), (route) =>
      reachable ? fulfillJson(route, {}) : route.abort('failed'),
    );
    await context.route(isApi('/auth/logout'), (route) => {
      if (!reachable)
        return failure === 'unreachable'
          ? route.abort('failed')
          : fulfillJson(route, {message: 'Unavailable'}, 503);
      logouts++;
      session.account = null;
      return fulfillJson(route, {});
    });
    await openProfile(page, firstAccount);
    await page.evaluate(() => {
      const original = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (
        this: Storage,
        key: string,
        value: string,
      ) => void;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'wisp-pending-logout') throw new DOMException('Full', 'QuotaExceededError');
        original.call(this, key, value);
      };
    });
    await page.getByTestId('log-out-button').click();
    await expect(page).toHaveURL(/\/login$/);
    await leaveWisp(page);

    reachable = true;
    await page.goBack({waitUntil: 'commit'});
    await expect.poll(() => logouts, {timeout: retryWithin}).toBe(1);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY)).toBe(
      JSON.stringify(['visible']),
    );
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(firstAccount.name)).toHaveCount(0);
  });
}
