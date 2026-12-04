import {faker} from '@faker-js/faker';
import {APIRequestContext, type Page, test as base, expect} from '@playwright/test';
import type {
  EmailVerifyRequest,
  ImportReminderList,
  LatestDataExportResponse,
  NotificationSettings,
  SignUpRequest,
  SupportBanner,
  TagWithCount,
} from '@wisp/contracts';
import {loadEnv} from 'vite';

import {AccountSettingsPage} from './pages/account-settings.page';
import {AppearanceSettingsPage} from './pages/appearance-settings.page';
import {HomePage} from './pages/home.page';
import {LoginPage} from './pages/login.page';
import {ResetPasswordPage} from './pages/reset-password.page';
import {SecuritySettingsPage} from './pages/security-settings.page';
import {SignupPage} from './pages/signup.page';
import {VerifyEmailChangePage} from './pages/verify-email-change.page';
import {VerifyEmailPage} from './pages/verify-email.page';
import {mockBankConnections, mockEmptyHome, mockFileImportOff, mockJson} from './utils/api-mocks';
import {EmailUtils} from './utils/email-utils';

const env = loadEnv('development', process.cwd(), '');
export const API_URL = env.VITE_API_URL;
/** The API refuses login, signup and other changes without the app's Origin, which browsers send. */
export const APP_ORIGIN_HEADERS = {Origin: new URL(env.VITE_APP_URL).origin};

export type TestAccount = {name: string; email: string; password: string};

/**
 * Signs up a new account and verifies it through the API and Mailpit. Tests that change account
 * data or need an account without bank data use this instead of a shared seeded account, so they
 * do not depend on test order and stay safe to retry.
 */
export async function createVerifiedAccount(request: APIRequestContext): Promise<TestAccount> {
  const account = {
    name: '',
    email: faker.internet.email().toLowerCase(),
    password: faker.internet.password({length: 12}),
  };
  const signup = await request.post(`${API_URL}/auth/signup`, {
    data: {email: account.email, password: account.password} satisfies SignUpRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(signup.status()).toBe(202);

  const code = await EmailUtils.getVerificationCode(account.email);
  const verify = await request.post(`${API_URL}/auth/signup/verify`, {
    data: {email: account.email, code, password: account.password} satisfies EmailVerifyRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(verify.status()).toBe(200);

  return account;
}

type Fixtures = {
  /**
   * Fully mocked specs (empty `storageState`) start with no bank connections and no push, so
   * opening the app never reaches the real API for them. A spec's own bank-connection mock takes precedence.
   */
  defaultApi: void;
  /** A new verified account without bank data; the test's browser context is logged in as it. */
  freshAccount: TestAccount;
  accountSettingsPage: AccountSettingsPage;
  appearanceSettingsPage: AppearanceSettingsPage;
  homePage: HomePage;
  loginPage: LoginPage;
  resetPasswordPage: ResetPasswordPage;
  securitySettingsPage: SecuritySettingsPage;
  signupPage: SignupPage;
  verifyEmailChangePage: VerifyEmailChangePage;
  verifyEmailPage: VerifyEmailPage;
};

/** The `page` fixture of a spec without a saved login has these mocks; a spec that opens another tab adds them to it. */
export async function mockDefaultApi(page: Page) {
  await mockBankConnections(page, []);
  await mockEmptyHome(page);
  // The shell asks whether file import is on; specs of import turn it on with their own route.
  await mockFileImportOff(page, API_URL);
  // Account settings read alert choices; this server sends no push.
  await mockJson(page, `${API_URL}/notifications`, {
    publicKey: null,
    preferences: {bankConnections: true},
  } satisfies NotificationSettings);
  // Transactions name the owner's tags in the Tags filter.
  await mockJson(page, `${API_URL}/tags`, [] satisfies TagWithCount[]);
  // Home and Notifications read the import reminders once a spec turns file import on; there are none.
  await mockJson(page, `${API_URL}/import-reminders`, {reminders: []} satisfies ImportReminderList);
  // Help and Settings show the operator's support banner; none is set.
  await mockJson(page, `${API_URL}/support-banner`, {text: null} satisfies SupportBanner);
  // Settings › Data shows the latest export; there is none.
  await mockJson(page, `${API_URL}/data-exports/latest`, {
    export: null,
  } satisfies LatestDataExportResponse);
}

export const test = base.extend<Fixtures>({
  context: async ({context, browserName}, provide) => {
    // Playwright's Firefox 159 (build 1572) crashes the page once both the page and Playwright's own script read an
    // element's `ariaLabelledByElements`, as axe and named locators do on any aria-labelledby. The page falls back to
    // the attribute instead (https://github.com/microsoft/playwright/issues/43967, fixed from Firefox build 1575).
    if (browserName === 'firefox')
      await context.addInitScript(() => {
        delete (Element.prototype as {ariaLabelledByElements?: unknown}).ariaLabelledByElements;
      });
    await provide(context);
  },
  page: async ({page}, provide) => {
    await provide(page);
    // A route handler still awaiting `route.fetch()` would otherwise fail the test as it closes.
    await page.unrouteAll({behavior: 'ignoreErrors'});
  },
  defaultApi: [
    async ({page, storageState}, provide) => {
      // Registered before the test body, so any later route for the same request wins.
      if (typeof storageState === 'object' && storageState.cookies.length === 0)
        await mockDefaultApi(page);
      await provide();
    },
    {auto: true},
  ],
  accountSettingsPage: async ({page}, provide) => provide(new AccountSettingsPage(page)),
  appearanceSettingsPage: async ({page}, provide) => provide(new AppearanceSettingsPage(page)),
  homePage: async ({page}, provide) => provide(new HomePage(page)),
  loginPage: async ({page}, provide) => provide(new LoginPage(page)),
  resetPasswordPage: async ({page}, provide) => provide(new ResetPasswordPage(page)),
  securitySettingsPage: async ({page}, provide) => provide(new SecuritySettingsPage(page)),
  signupPage: async ({page}, provide) => provide(new SignupPage(page)),
  verifyEmailChangePage: async ({page}, provide) => provide(new VerifyEmailChangePage(page)),
  verifyEmailPage: async ({page}, provide) => provide(new VerifyEmailPage(page)),
  freshAccount: async ({page}, provide) => {
    const account = await createVerifiedAccount(page.request);
    const login = await page.request.post(`${API_URL}/auth/login`, {
      data: {email: account.email, password: account.password},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(login.status()).toBe(200);
    // Sign-up asks for no name; tests that show the account name read this one.
    const name = faker.person.fullName();
    const named = await page.request.patch(`${API_URL}/accounts/me`, {
      data: {name},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(named.status()).toBe(200);
    await provide({...account, name});
  },
});

export {expect};
