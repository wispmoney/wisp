import {APIRequestContext, type Page, test as base, expect} from '@playwright/test';
import type {
  AccountUpdateRequest,
  ClosedTaskList,
  EmailVerifyRequest,
  ImportReminderList,
  LatestDataExportResponse,
  NotificationSettings,
  SignUpRequest,
  SupportBanner,
  TagWithCount,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';
import {loadEnv} from 'vite';

import {PASSWORD} from './data/auth.data';
import {mockApi, mockBankConnections, mockEmptyHome, mockFileImportOff} from './utils/api-mocks';
import {EmailUtils} from './utils/email-utils';

const env = loadEnv('development', process.cwd(), '');
export const API_URL = env.VITE_API_URL;
export const APP_ORIGIN_HEADERS = {Origin: new URL(env.VITE_APP_URL).origin};

export type TestAccount = {email: string; password: string};

export async function createUnverifiedAccount(
  request: APIRequestContext,
  email = EmailUtils.uniqueAddress().toLowerCase(),
): Promise<TestAccount> {
  const account = {
    email,
    password: PASSWORD,
  };
  const signup = await request.post(`${API_URL}/auth/signup`, {
    data: {email: account.email, password: account.password} satisfies SignUpRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(signup.status()).toBe(204);
  return account;
}

export async function createVerifiedAccount(
  request: APIRequestContext,
  email?: string,
): Promise<TestAccount> {
  const account = await createUnverifiedAccount(request, email);
  const code = await EmailUtils.getVerificationCode(account.email);
  expect(code, `a sign-up code in the newest email to ${account.email}`).not.toBe('');
  const verify = await request.post(`${API_URL}/auth/signup/verify`, {
    data: {email: account.email, code, password: account.password} satisfies EmailVerifyRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(verify.status()).toBe(200);

  return account;
}

export async function logIn(request: APIRequestContext, account: TestAccount) {
  const login = await request.post(`${API_URL}/auth/login`, {
    data: {email: account.email, password: account.password},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(login.status()).toBe(200);
}

type Fixtures = {
  inSetup: boolean;
  defaultApi: void;
  freshAccount: TestAccount;
  unverifiedAccount: TestAccount;
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>;
};

export async function mockDefaultApi(page: Page) {
  await mockBankConnections(page, []);
  await mockEmptyHome(page);
  await mockFileImportOff(page, API_URL);
  await mockApi<NotificationSettings>(page, `${API_URL}/notifications`, {
    publicKey: null,
    preferences: {bankConnections: true},
  });
  await mockApi<TagWithCount[]>(page, `${API_URL}/tags`, []);
  await mockApi<ImportReminderList>(page, `${API_URL}/import-reminders`, {reminders: []});
  await mockApi<ClosedTaskList>(page, `${API_URL}/closed-tasks`, {tasks: []});
  await mockApi<SupportBanner>(page, `${API_URL}/support-banner`, {text: null});
  await mockApi<LatestDataExportResponse>(page, `${API_URL}/data-exports/latest`, {export: null});
}

export const test = base.extend<Fixtures>({
  context: async ({context, browserName}, provide) => {
    // Playwright: its Firefox 159 (build 1572) crashes the page once both the page and Playwright's own script read an
    // element's `ariaLabelledByElements`, as axe and named locators do on any aria-labelledby; fixed from Firefox build
    // 1575 (https://github.com/microsoft/playwright/issues/43967).
    if (browserName === 'firefox')
      await context.addInitScript(() => {
        delete (Element.prototype as {ariaLabelledByElements?: unknown}).ariaLabelledByElements;
      });
    await provide(context);
  },
  page: async ({page}, provide) => {
    await provide(page);
    // Playwright: a route handler still awaiting `route.fetch()` fails the test as it closes unless its errors are ignored.
    await page.unrouteAll({behavior: 'ignoreErrors'});
  },
  defaultApi: [
    async ({page, storageState}, provide) => {
      // Playwright: the latest route for a request wins.
      if (typeof storageState === 'object' && storageState.cookies.length === 0)
        await mockDefaultApi(page);
      await provide();
    },
    {auto: true},
  ],
  inSetup: [false, {option: true}],
  freshAccount: async ({page, inSetup}, provide) => {
    const account = await createVerifiedAccount(page.request);
    await logIn(page.request, account);
    if (!inSetup) {
      const started = await page.request.patch(`${API_URL}/accounts/me`, {
        data: {setupDone: true} satisfies AccountUpdateRequest,
        headers: APP_ORIGIN_HEADERS,
      });
      expect(started.status()).toBe(200);
    }
    await provide(account);
  },
  unverifiedAccount: async ({page}, provide) => {
    const account = await createUnverifiedAccount(page.request);
    await logIn(page.request, account);
    await provide(account);
  },
  bankData: async ({page, freshAccount: _account}, provide) => {
    await provide(async (data) => {
      const response = await page.request.post(`${API_URL}/test-data/bank-connections`, {
        data,
        headers: APP_ORIGIN_HEADERS,
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as TestBankDataResponse;
    });
  },
});

export {expect};
export {accountDeletion} from './parts/account-deletion';
export {accountsPage} from './parts/accounts-page';
export {addDataPage, openStatementStep} from './parts/add-data-page';
export {categorizeWalk} from './parts/categorize-walk';
export {duplicates} from './parts/duplicates';
export {filterPanel} from './parts/filter-panel';
export {home, onlyMainAccount} from './parts/home';
export {loginForm} from './parts/login-form';
export {loginSettings} from './parts/login-settings';
export {merchantDetails, merchantPanel} from './parts/merchant-details';
export {monthStart} from './parts/month-start';
export {organizeSheet} from './parts/organize-sheet';
export {preferencesSettings} from './parts/preferences-settings';
export {bulkEditing, messages, notice, transactionsMenu} from './parts/bulk-editing';
export {openQuickSearch, quickSearch} from './parts/quick-search';
export {settingsDialog} from './parts/settings-dialog';
export {sidebar} from './parts/sidebar';
export {signupForm} from './parts/signup-form';
export {statementImport} from './parts/statement-import';
export {toDo} from './parts/to-do';
export {transactionDetails} from './parts/transaction-details';
export {sortMenu, transactionList} from './parts/transaction-list';
export {rowParts, transactionRow} from './parts/transaction-row';
export {verifyEmailForm} from './parts/verify-email-form';
