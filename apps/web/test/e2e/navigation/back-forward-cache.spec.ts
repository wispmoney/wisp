import type {BrowserContext, Page} from '@playwright/test';
import type {Account, BankConnection} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {expect, mockDefaultApi, test} from '../../fixtures';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, mockBankRefresh, mockJson} from '../../utils/api-mocks';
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
  await context.route('**/accounts/me', (route) =>
    session.account
      ? fulfillJson(route, session.account)
      : fulfillJson(route, {message: 'Unauthorized'}, 401),
  );
  // Each document counts the times the browser restores it from the back-forward cache.
  await context.addInitScript((key) => {
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key)) + 1));
    });
  }, RESTORES_KEY);
  return session;
}

/** Only the chrome project lets the browser restore a page; the others load it again on Back. */
async function expectRestoredByChrome(page: Page) {
  const restores = await page.evaluate((key) => Number(sessionStorage.getItem(key)), RESTORES_KEY);
  expect(restores).toBe(test.info().project.name === 'chrome' ? 1 : 0);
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
  await expectRestoredByChrome(page);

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
  await mockAccountsApi(page, () => ({
    connections: session.account?.id === secondAccount.id ? [secondConnection] : [firstConnection],
  }));
  await mockBankRefresh(page);
  await mockJson(page, '**/bank-connections/aspsps', []);
  await page.route('**/bank-connections', async (route) => {
    if (session.account?.id === secondAccount.id) await secondHeld;
    await route.fallback();
  });

  await page.goto('/accounts');
  await expect(page.getByText(firstBankAccount)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache') ?? ''))
    .toContain(firstBankAccount);
  await leaveWisp(page);

  session.account = secondAccount;
  const askingForSecond = page.waitForRequest(
    (request) => request.resourceType() === 'fetch' && request.url().endsWith('/bank-connections'),
  );
  try {
    await page.goBack({waitUntil: 'commit'});
    await askingForSecond;
    await expect(page.getByText(secondAccount.email)).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  } finally {
    releaseSecond();
  }
  await expect(page.getByText(secondBankAccount)).toBeVisible();
  await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  await expectRestoredByChrome(page);
});

test('Back to Wisp after its session ended opens login', async ({context, page}) => {
  const session = await mockSession(context);
  await openProfile(page, firstAccount);
  await leaveWisp(page);

  session.account = null;
  await page.goBack({waitUntil: 'commit'});
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(firstAccount.name)).toHaveCount(0);
  await expectRestoredByChrome(page);
});
