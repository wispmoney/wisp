import type {Page} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {payments} from '../../data/recurring-bank-data.data';
import {
  API_URL,
  createUnverifiedAccount,
  createVerifiedAccount,
  expect,
  home,
  logIn,
  loginForm,
  loginSettings,
  preferencesSettings,
  settingsDialog,
  sidebar,
  test,
  transactionDetails,
  transactionList,
  verifyEmailForm,
} from '../../fixtures';
import {
  expectSaidOnce,
  expectUnrecognizedFailures,
  failureAtButton,
} from '../../utils/access-pages';
import {TOO_MANY_REQUESTS, holdRequests, loseReplies, rateLimited} from '../../utils/api-mocks';
import {animationsSettled, recordAuthPageEntrances} from '../../utils/layout';
import {expectAskedAgain} from '../../utils/settings';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {chooseCategory} from '../../utils/transaction-details';
import {LOGIN_PAGE} from '../../utils/url';

const WAITING: TestBankTransactionInput[] = ['2026-12-03', '2027-01-15'].map(
  (categoryWaitingUntil, index) => ({
    amount: '-4.00',
    bookingDate: `2026-09-0${index + 1}`,
    description: 'Example Waiting',
    category: null,
    categoryStatus: 'PENDING',
    categorySource: null,
    categoryWaitingUntil,
  }),
);

const SHOP = 'Example Shop';
const SHOP_PAYMENTS = [
  ...payments(SHOP, 'SERVICES', [['2026-09-11', '-10.00']]),
  ...payments(SHOP, 'SHOPPING', [
    ['2026-09-09', '-12.00'],
    ['2026-09-07', '-12.00'],
  ]),
];

const pagesThatEverHeld = (page: Page, text: string) =>
  page.evaluateHandle((wanted) => {
    const seenOn: string[] = [];
    new MutationObserver((changes) => {
      const added = changes.flatMap(({addedNodes, target}) => [target, ...addedNodes]);
      if (added.some((node) => node.textContent?.includes(wanted))) seenOn.push(location.pathname);
    }).observe(document, {subtree: true, childList: true, characterData: true});
    return seenOn;
  }, text);

test.describe('Login', () => {
  test.describe('Opening Wisp signed out', () => {
    // Playwright: page.route never sees what a service worker serves.
    test.use({serviceWorkers: 'block'});

    test('the login page is titled Wisp, with its heading and form at full opacity from the first frame', async ({
      page,
    }) => {
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/login');
      await expect(page).toHaveTitle('Wisp');
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Log in to Wisp');
      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
      ]);
    });

    test('the signup page opens with its heading and form at full opacity from the first frame', async ({
      page,
    }) => {
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/signup');
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Create your account');
      expect(await entrances()).toEqual([
        {element: 'Create your account', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
      ]);
    });

    test('with reduced motion, auth headings and forms appear without fading in', async ({
      page,
    }) => {
      await page.emulateMedia({reducedMotion: 'reduce'});
      const entrances = await recordAuthPageEntrances(page);
      await page.goto('/login');
      await loginForm(page).forgotPassword.click();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Reset your password');
      await page.getByRole('textbox', {name: 'Email', exact: true}).fill('user@example.com');
      await page.getByRole('button', {name: 'Send reset link'}).click();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Check your email');

      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
        {element: 'Reset your password', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
        {element: 'Check your email', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
      ]);
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    });

    test('shows the login form while the requested page is still loading', async ({
      page,
      context,
    }) => {
      const loginScripts = new Set<string>();
      const loginTab = await context.newPage();
      loginTab.on('request', (request) => {
        if (request.resourceType() === 'script') loginScripts.add(request.url());
      });
      await loginTab.goto('/login');
      await expect(loginForm(loginTab).email).toBeVisible();
      await loginTab.close();
      await holdRequests(page, '**/*.js', {when: (request) => !loginScripts.has(request.url())});
      let sessionChecks = 0;
      page.on('request', (request) => {
        if (request.url() === `${API_URL}/accounts/me`) sessionChecks++;
      });

      await page.goto('/');

      await expect(page).toHaveURL('/login');

      await expect(loginForm(page).email).toBeVisible();
      expect(sessionChecks).toBe(1);
    });
  });

  test.describe('Successful login flow', () => {
    test('should login successfully with verified account and redirect to home page', async ({
      page,
      request,
    }) => {
      const account = await createVerifiedAccount(request);
      await loginForm(page).logIn(account.email, account.password);
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();
    });

    test('switching accounts opens Home, and keeps transactions, the waiting note and an unfinished correction with their person', async ({
      page,
      context,
      request,
      freshAccount: account,
      bankData,
    }) => {
      test.setTimeout(30000);
      const otherAccount = await createVerifiedAccount(request);
      const {bankAccounts} = await bankData({
        accounts: [{transactions: [...SHOP_PAYMENTS, ...WAITING]}],
      });
      const transactionUrl = `/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`;
      const details = transactionDetails(page);
      const note = transactionList(page).waitingNote;
      const correction = details.heading('Review changes');
      const showsProfileOf = async (email: string) => {
        await loginSettings(page).open();
        await expect(loginSettings(page).email).toContainText(email);
      };

      await page.goto(transactionUrl);
      await expect(details.heading(SHOP)).toBeVisible();
      await note.getByRole('button', {name: 'Close'}).click();
      await expect(note).toBeHidden();
      await chooseCategory(page, 'Travel');
      await expect(correction).toBeVisible();

      const signedIn = page.waitForResponse(
        (response) => response.url() === `${API_URL}/accounts/me` && response.ok(),
      );
      await logIn(page.request, otherAccount);
      await bankData({accounts: [{transactions: WAITING}]});
      await context.setOffline(true);
      await context.setOffline(false);
      await signedIn;
      await home(page).arrived();
      await expect(correction).toBeHidden();
      await page.goto(transactionUrl);
      await expect(
        page.getByRole('heading', {name: "Couldn't find this transaction"}),
      ).toBeVisible();
      await expect(correction).toBeHidden();
      await expect(note).toBeVisible();
      await showsProfileOf(otherAccount.email);

      await settingsDialog(page).logOut();
      await expect(loginForm(page).email).toBeVisible();
      await loginForm(page).logIn(account.email, account.password);
      await home(page).arrived();
      await page.goto(transactionUrl);
      await expect(details.heading(SHOP)).toBeVisible();
      await expect(correction).toBeHidden();
      await expect(note).toBeHidden();

      await settingsDialog(page).logOut();
      await expect(loginForm(page).email).toBeVisible();
      await loginForm(page).logIn(otherAccount.email, otherAccount.password);
      await home(page).arrived();
      await page.goto(transactionUrl);
      await expect(
        page.getByRole('heading', {name: "Couldn't find this transaction"}),
      ).toBeVisible();
      await expect(note).toBeVisible();
    });

    test('someone who logs in after a logout in the same tab sees only their own transactions', async ({
      page,
      request,
      bankData,
    }) => {
      const next = await createVerifiedAccount(request);
      await logIn(request, next);
      await importStatements(request, [
        statementFile(
          'statement.xml',
          camt053({entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Bakery'}]}),
        ),
      ]);
      await bankData({accounts: [{transactions: SHOP_PAYMENTS}]});
      const main = page.getByRole('main');
      await page.goto('/transactions');
      await expect(main.getByText(SHOP).first()).toBeVisible();
      await settingsDialog(page).logOut();
      await expect(loginForm(page).email).toBeVisible();

      const pagesWithTheOneBefore = await pagesThatEverHeld(page, SHOP);
      const release = await holdRequests(page, `${API_URL}/bank-transactions?**`);
      try {
        await loginForm(page).submitWith(next.email, next.password);
        await sidebar(page).item('Transactions').click();
        await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
      } finally {
        release();
      }
      await expect(main.getByText('Example Bakery').first()).toBeVisible();
      expect(await pagesWithTheOneBefore.jsonValue()).toEqual([]);
    });

    test('should redirect to home page if a logged in user navigates to /login', async ({
      page,
      request,
    }) => {
      const account = await createVerifiedAccount(request);
      await loginForm(page).logIn(account.email, account.password);
      await home(page).arrived();

      // Playwright: the redirect home can come before the load event, which would interrupt goto.
      await page.goto('/login', {waitUntil: 'commit'});

      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();
      await expect(page).not.toHaveURL(LOGIN_PAGE);
    });

    test('should redirect to verify email page for unverified account', async ({page, request}) => {
      const account = await createUnverifiedAccount(request);
      await loginForm(page).logIn(account.email, account.password);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
    });

    test('Help opens from the login page, and Back returns to it with the email still there', async ({
      page,
    }) => {
      await page.goto('/login');
      const form = loginForm(page);
      await form.email.fill('user@example.com');
      await form.help.click();
      await expect(page).toHaveURL('/help');
      await page.goBack();
      await expect(page).toHaveURL('/login');
      await expect(form.email).toHaveValue('user@example.com');
      await expect(form.password).toHaveValue('');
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
      await expect(page.getByRole('heading', {level: 1})).toBeFocused();
      await animationsSettled(page.locator('main'));

      expect(await entrances()).toEqual([
        {element: 'Log in to Wisp', shownAtOnce: true},
        {element: 'form', shownAtOnce: true},
        {element: 'Reset your password', shownAtOnce: false},
        {element: 'form', shownAtOnce: false},
      ]);
    });
  });

  test.describe('Validation errors', () => {
    for (const {name, email, password, error} of [
      {
        name: 'non-existent email',
        email: 'nonexistent@test.com',
        password: 'password',
        error: 'The email or password is wrong.',
      },
      {
        name: 'empty email',
        email: '',
        password: 'example-password',
        error: 'Enter your email address.',
      },
      {
        name: 'empty password',
        email: 'user@example.com',
        password: '',
        error: 'Enter your password.',
      },
    ] as const) {
      test(`should show error for ${name}`, async ({page}) => {
        await loginForm(page).logIn(email, password);
        await expect(page.getByText(error)).toBeVisible();
      });
    }

    test('a failure the form does not recognize shows one line at the button, keeps what was typed and moves nothing', async ({
      page,
    }) => {
      await page.goto('/login');
      const form = loginForm(page);
      await form.email.fill('user@example.com');
      await form.password.fill('example-password');
      const places = await expectUnrecognizedFailures(page, {
        url: `${API_URL}/auth/login`,
        send: () => form.submit.click(),
        button: form.submit,
        message: "Couldn't log you in. Try again.",
        fields: [form.email, form.password],
      });
      expect(places).toHaveLength(1);

      await rateLimited(page, `${API_URL}/auth/login`, {times: 1});
      await form.submit.click();
      await expectSaidOnce(
        page,
        failureAtButton(page, 'Too many requests. Try again in 30 seconds.'),
      );
      for (const [minutes, wait] of [
        [15, '15 minutes'],
        [24 * 60, '24 hours'],
      ] as const) {
        await rateLimited(page, `${API_URL}/auth/login`, {
          times: 1,
          body: {...TOO_MANY_REQUESTS, retryAfterSeconds: minutes * 60},
        });
        await form.submit.click();
        await expectSaidOnce(
          page,
          failureAtButton(page, `Too many requests. Try again in ${wait}.`),
        );
      }
      await loseReplies(page, `${API_URL}/auth/login`, {times: 1, arrives: false});
      await form.submit.click();
      await expectSaidOnce(page, failureAtButton(page, "Couldn't log you in. Try again."));
    });

    test('an incorrect password shows its error and is asked for again', async ({
      page,
      request,
    }) => {
      const account = await createVerifiedAccount(request);
      const form = loginForm(page);
      await form.logIn(account.email, 'wrongpassword');
      await expectAskedAgain(form.password, 'The email or password is wrong.');
    });
  });
});
