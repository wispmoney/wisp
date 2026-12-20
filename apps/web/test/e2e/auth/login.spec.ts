import type {BankTransactionCategoryImpact, BankTransactionReviewCounts} from '@wisp/contracts';

import {
  OWN_TRANSFER_ACCOUNT_EMAIL,
  OWN_TRANSFER_ACCOUNT_PASSWORD,
  UNVERIFIED_ACCOUNT_EMAIL,
  UNVERIFIED_ACCOUNT_PASSWORD,
  VERIFIED_ACCOUNT_EMAIL,
  VERIFIED_ACCOUNT_PASSWORD,
} from '../../constants/seed.constants';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {LoginPage} from '../../pages/login.page';
import {fulfillJson, mockApi, mockJson} from '../../utils/api-mocks';
import {recordAuthPageEntrances} from '../../utils/layout';
import {pickTransactionCategory} from '../../utils/transaction-category';

const TRANSACTION_ID = '00000000-0000-4000-8000-000000000011';
const WAITING = {waiting: 2, waitingUntil: '2026-12-03', waitingLast: '2027-01-15'};
const IMPACT: BankTransactionCategoryImpact = {
  action: 'APPLY',
  category: 'TRAVEL',
  total: 1,
  transactions: [
    {
      id: '00000000-0000-4000-8000-0000000000f1',
      displayDescription: 'Coffee shop',
      transactionDate: '2026-09-01',
      bookingDate: null,
      amount: '-3.50',
      currency: 'EUR',
      category: 'EATING_OUT',
      categorySource: 'AI',
      categoryStatus: 'COMPLETED',
    },
  ],
};

test.describe('Login', () => {
  test.describe('Opening Wisp signed out', () => {
    // Playwright: page.route misses requests a service worker answers.
    test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

    test('the login page is titled Wisp, with its heading and form at full opacity from the first frame', async ({
      page,
      loginPage,
    }) => {
      await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
      const entrances = await recordAuthPageEntrances(page);
      await loginPage.navigate();
      await expect(page).toHaveTitle('Wisp');
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Log in to Wisp');
      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
      ]);
    });

    test('the signup page opens with its heading and form at full opacity from the first frame', async ({
      page,
    }) => {
      await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/signup');
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Create your Wisp account');
      expect(await entrances()).toEqual([
        {element: 'Create your Wisp account', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
      ]);
    });

    test('with reduced motion, auth headings and form cards appear without fading in', async ({
      page,
      loginPage,
      resetPasswordPage,
    }) => {
      await page.emulateMedia({reducedMotion: 'reduce'});
      await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
      await mockApi(page, '**/auth/reset-password/request', {message: 'Sent'});
      const entrances = await recordAuthPageEntrances(page);
      await loginPage.navigate();
      await loginPage.forgotPasswordLink.click();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Reset your password');
      await resetPasswordPage.emailInput.fill('user@example.com');
      await resetPasswordPage.continueButton.click();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Check your email');

      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Reset your password', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Check your email', shownAtOnce: true},
      ]);
    });

    test('shows the login form while the requested page is still loading', async ({
      page,
      context,
      loginPage,
    }) => {
      await context.route('**/accounts/me', (route) =>
        fulfillJson(route, {message: 'Unauthorized'}, 401),
      );
      const loginScripts = new Set<string>();
      const loginTab = await context.newPage();
      loginTab.on('request', (request) => {
        if (request.resourceType() === 'script') loginScripts.add(request.url());
      });
      await loginTab.goto('/login');
      await expect(new LoginPage(loginTab).emailInput).toBeVisible();
      await loginTab.close();
      await page.route('**/*.js', async (route) => {
        if (loginScripts.has(route.request().url())) await route.continue();
      });

      await page.goto('/');

      await loginPage.expectToBeOnPage();
      await expect(loginPage.emailInput).toBeVisible();
    });
  });

  test.describe('Successful login flow', () => {
    test('should login successfully with verified account and redirect to home page', async ({
      loginPage,
      homePage,
    }) => {
      await loginPage.login(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
    });

    test('switching accounts keeps transactions, the waiting note and an unfinished correction with their person', async ({
      page,
      context,
      loginPage,
      homePage,
    }) => {
      test.setTimeout(30000);
      const otherAccount = {
        email: OWN_TRANSFER_ACCOUNT_EMAIL,
        password: OWN_TRANSFER_ACCOUNT_PASSWORD,
      };
      const transactionUrl = `/transactions?transactionId=${TRANSACTION_ID}`;
      await page.route('**/bank-transactions/review-counts', async (route) => {
        const response = await route.fetch();
        const counts = (await response.json()) as BankTransactionReviewCounts;
        await route.fulfill({response, json: {...counts, ...WAITING}});
      });
      await mockJson(page, `**/bank-transactions/${TRANSACTION_ID}/category-impact?**`, IMPACT);
      const inspector = page.getByTestId('bank-transaction-inspector');
      const coffeeShop = inspector.getByRole('heading', {name: 'Coffee shop', exact: true});
      const note = page.getByTestId('waiting-note');
      const correction = page.getByTestId('category-impact-step');

      await loginPage.login(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await homePage.expectToBeOnPage();
      await page.goto(transactionUrl);
      await expect(coffeeShop).toBeVisible();
      await note.getByRole('button', {name: 'Close'}).click();
      await expect(note).toBeHidden();
      await pickTransactionCategory(page, 'Travel');
      await expect(correction).toBeVisible();

      const signedIn = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/accounts/me' && response.ok(),
      );
      expect(
        (
          await page.request.post(`${API_URL}/auth/login`, {
            data: {email: otherAccount.email, password: otherAccount.password},
            headers: APP_ORIGIN_HEADERS,
          })
        ).status(),
      ).toBe(200);
      await context.setOffline(true);
      await context.setOffline(false);
      await signedIn;
      await expect(page.getByRole('heading', {name: 'Transaction not found'})).toBeVisible();
      await expect(correction).toBeHidden();
      await expect(note).toBeVisible();
      await homePage.openProfile();
      await expect(homePage.accountEmail).toHaveText(otherAccount.email);

      await homePage.logOut();
      await loginPage.expectToBeOnPage();
      await loginPage.login(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await homePage.expectToBeOnPage();
      await page.goto(transactionUrl);
      await expect(coffeeShop).toBeVisible();
      await expect(correction).toBeHidden();
      await expect(note).toBeHidden();

      await homePage.logOut();
      await loginPage.expectToBeOnPage();
      await loginPage.login(otherAccount.email, otherAccount.password);
      await homePage.expectToBeOnPage();
      await page.goto(transactionUrl);
      await expect(page.getByRole('heading', {name: 'Transaction not found'})).toBeVisible();
      await expect(note).toBeVisible();
    });

    test('should redirect to home page if a logged in user navigates to /login', async ({
      page,
      loginPage,
      homePage,
    }) => {
      await loginPage.login(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await homePage.expectToBeOnPage();

      // Playwright: a redirect before the page's load event interrupts goto.
      await page.goto('/login', {waitUntil: 'commit'});

      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
      expect(page.url()).not.toContain('/login');
    });

    test('should redirect to verify email page for unverified account', async ({
      loginPage,
      verifyEmailPage,
    }) => {
      await loginPage.login(UNVERIFIED_ACCOUNT_EMAIL, UNVERIFIED_ACCOUNT_PASSWORD);
      await verifyEmailPage.expectToBeOnPage();
    });

    test('should navigate to signup on link click', async ({page, loginPage}) => {
      await loginPage.navigate();
      await loginPage.signupLink.click();
      expect(page.url()).toContain('/signup');
    });

    test('should navigate to reset password page when link is clicked, fading in its heading and form', async ({
      page,
      loginPage,
    }) => {
      const entrances = await recordAuthPageEntrances(page);
      await loginPage.navigate();
      await loginPage.forgotPasswordLink.click();
      await expect(page).toHaveURL('/reset-password');
      await expect(page.locator('#auth-title')).toHaveCSS('opacity', '1');
      await expect(page.getByTestId('auth-content')).toHaveCSS('opacity', '1');

      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Reset your password', shownAtOnce: false},
        {element: 'form card', shownAtOnce: false},
      ]);
    });
  });

  test.describe('Validation errors', () => {
    for (const {name, email, password, error} of [
      {
        name: 'non-existent email',
        email: 'nonexistent@test.com',
        password: 'password',
        error: 'invalidCredentialsError',
      },
      {
        name: 'incorrect password',
        email: VERIFIED_ACCOUNT_EMAIL,
        password: 'wrongpassword',
        error: 'invalidCredentialsError',
      },
      {name: 'empty email', email: '', password: VERIFIED_ACCOUNT_PASSWORD, error: 'requiredError'},
      {name: 'empty password', email: VERIFIED_ACCOUNT_EMAIL, password: '', error: 'requiredError'},
    ] as const) {
      test(`should show error for ${name}`, async ({loginPage}) => {
        await loginPage.login(email, password);
        await expect(loginPage[error]).toBeVisible();
      });
    }
  });
});
