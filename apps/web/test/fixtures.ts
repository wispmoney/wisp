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
  TestBankDataRequest,
  TestBankDataResponse,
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
export const APP_ORIGIN_HEADERS = {Origin: new URL(env.VITE_APP_URL).origin};

export type TestAccount = {name: string; email: string; password: string};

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
  defaultApi: void;
  freshAccount: TestAccount;
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>;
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

export async function mockDefaultApi(page: Page) {
  await mockBankConnections(page, []);
  await mockEmptyHome(page);
  await mockFileImportOff(page, API_URL);
  await mockJson(page, `${API_URL}/notifications`, {
    publicKey: null,
    preferences: {bankConnections: true},
  } satisfies NotificationSettings);
  await mockJson(page, `${API_URL}/tags`, [] satisfies TagWithCount[]);
  await mockJson(page, `${API_URL}/import-reminders`, {reminders: []} satisfies ImportReminderList);
  await mockJson(page, `${API_URL}/support-banner`, {text: null} satisfies SupportBanner);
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
    const name = faker.person.fullName();
    const named = await page.request.patch(`${API_URL}/accounts/me`, {
      data: {name},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(named.status()).toBe(200);
    await provide({...account, name});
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
