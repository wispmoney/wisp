import {
  UNVERIFIED_ACCOUNT_EMAIL,
  UNVERIFIED_ACCOUNT_PASSWORD,
  VERIFIED_ACCOUNT_EMAIL,
  VERIFIED_ACCOUNT_PASSWORD,
} from '../../constants/seed.constants';
import {
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  profileSettings,
  settingsDialog,
  sidebar,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillJson, mockApi} from '../../utils/api-mocks';
import {recordAuthPageEntrances} from '../../utils/layout';

test.describe('Login', () => {
  test.describe('Opening Wisp signed out', () => {
    // Every script must pass through page.route, not the offline shell.
    test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

    test('the login page is titled Wisp, with its heading and form at full opacity from the first frame', async ({
      page,
    }) => {
      await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/login');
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
    }) => {
      await page.emulateMedia({reducedMotion: 'reduce'});
      await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
      await mockApi(page, '**/auth/reset-password/request', {message: 'Sent'});
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/login');
      await loginForm(page).forgotPassword.click();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Reset your password');
      await page.getByRole('textbox', {name: 'Email', exact: true}).fill('user@example.com');
      await page.getByRole('button', {name: 'Send reset link'}).click();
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
      await expect(loginForm(loginTab).email).toBeVisible();
      await loginTab.close();
      await page.route('**/*.js', async (route) => {
        if (loginScripts.has(route.request().url())) await route.continue();
      });

      await page.goto('/');

      await expect(page).toHaveURL('/login');

      await expect(loginForm(page).email).toBeVisible();
    });
  });

  test.describe('Successful login flow', () => {
    test('should login successfully with verified account and redirect to home page', async ({
      page,
    }) => {
      await loginForm(page).logIn(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
    });

    test('should isolate transaction cache when switching accounts', async ({page, request}) => {
      const otherAccount = await createVerifiedAccount(request);
      const transactionUrl = '/transactions?transactionId=00000000-0000-4000-8000-000000000011';

      await loginForm(page).logIn(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await home(page).arrived();
      await page.goto(transactionUrl);
      const inspector = page.getByTestId('bank-transaction-inspector');
      await expect(
        inspector.getByRole('heading', {name: 'Coffee shop', exact: true}),
      ).toBeVisible();
      await inspector.getByRole('button', {name: 'Close transaction details'}).click();
      await expect(inspector).toBeHidden();

      await settingsDialog(page).logOut();
      await expect(page).toHaveURL('/login');
      await expect(loginForm(page).email).toBeVisible();
      await loginForm(page).logIn(otherAccount.email, otherAccount.password);
      await home(page).arrived();

      await page.goto(transactionUrl);
      await expect(page.getByRole('heading', {name: 'Transaction not found'})).toBeVisible();
    });

    test('should redirect to home page if a logged in user navigates to /login', async ({page}) => {
      await loginForm(page).logIn(VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
      await home(page).arrived();

      // The redirect home can come before the page's load event, which would interrupt goto.
      await page.goto('/login', {waitUntil: 'commit'});

      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
      expect(page.url()).not.toContain('/login');
    });

    test('should redirect to verify email page for unverified account', async ({page}) => {
      await loginForm(page).logIn(UNVERIFIED_ACCOUNT_EMAIL, UNVERIFIED_ACCOUNT_PASSWORD);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
    });

    test('should navigate to signup on link click', async ({page}) => {
      await page.goto('/login');
      await loginForm(page).signUp.click();
      expect(page.url()).toContain('/signup');
    });

    test('should navigate to reset password page when link is clicked, fading in its heading and form', async ({
      page,
    }) => {
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/login');
      await loginForm(page).forgotPassword.click();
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
        error: 'Invalid email or password.',
      },
      {
        name: 'incorrect password',
        email: VERIFIED_ACCOUNT_EMAIL,
        password: 'wrongpassword',
        error: 'Invalid email or password.',
      },
      {name: 'empty email', email: '', password: VERIFIED_ACCOUNT_PASSWORD, error: 'Required'},
      {name: 'empty password', email: VERIFIED_ACCOUNT_EMAIL, password: '', error: 'Required'},
    ] as const) {
      test(`should show error for ${name}`, async ({page}) => {
        await loginForm(page).logIn(email, password);
        await expect(page.getByText(error)).toBeVisible();
      });
    }
  });
});
