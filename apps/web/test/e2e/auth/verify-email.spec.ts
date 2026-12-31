import type {BrowserContext, Page} from '@playwright/test';
import type {EmailVerifyRequest} from '@wisp/contracts';

import {OTHER_PASSWORD, PASSWORD} from '../../data/auth.data';
import {invalidEmailVerifySearchParams} from '../../data/verify-email-params.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataPage,
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  loginSettings,
  preferencesSettings,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {expectResent, expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
  watchPlaces,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {LOGIN_PAGE, withSearchParams} from '../../utils/url';

const verifyEmailUrl = (params: object) => withSearchParams('/verify-email', params);

async function signUpIn(page: Page) {
  await page.goto('/signup');
  const email = (await signupForm(page).signUp()).toLowerCase();
  await expect(verifyEmailForm(page).heading).toBeVisible();
  return {email, code: await EmailUtils.getVerificationCode(email)};
}

function countConfirmations(context: BrowserContext) {
  let count = 0;
  context.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/auth/signup/verify')) count++;
  });
  return () => count;
}

async function listenAsAnotherTab(context: BrowserContext, email: string) {
  const listener = await context.newPage();
  await listener.goto('/privacy');
  await listener.evaluate(async (address) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'));
    const heard: object[] = [];
    const channel = new BroadcastChannel(`wisp-sign-up:${hex.join('')}`);
    channel.onmessage = ({data}) => heard.push(data as object);
    Object.assign(window, {heard});
  }, email);
  return () => listener.evaluate(() => (window as unknown as {heard: object[]}).heard);
}

async function sleepsUntilWoken(page: Page) {
  await page.addInitScript(() => {
    const woken = new Promise<void>((wake) => Object.assign(window, {wake}));
    window.BroadcastChannel = class extends BroadcastChannel {
      override addEventListener(type: string, hear: EventListenerOrEventListenerObject) {
        super.addEventListener(type, (event) => {
          void woken.then(() => typeof hear === 'function' && hear(event));
        });
      }
    };
  });
  return () => page.evaluate(() => (window as unknown as {wake: () => void}).wake());
}

test.describe('Email Verification', () => {
  for (const {width, theme} of [
    {width: 320, theme: 'dark'},
    {width: 1000, theme: 'light'},
  ] as const)
    test(`a long address fits at ${width}px in ${theme}, also at 150% text`, async ({page}) => {
      await page.setViewportSize({width, height: 700});
      await storeTheme(page, theme);
      const email =
        'a.very.long.address.that.goes.on.and.on.for.a.while@mail.subdomain.example.com';
      await page.goto(verifyEmailUrl({email}));
      await expectTheme(page, theme);
      await expect(
        page.getByText(`Enter the 6-digit code from the email to ${email}.`),
      ).toBeVisible();
      const fits = async () => {
        await expectNoHorizontalOverflow(page);
        const cut = await page
          .locator('main :is(h1, p, label, button)')
          .evaluateAll((parts) =>
            parts
              .filter((part) => part.clientWidth > 0 && part.scrollWidth > part.clientWidth)
              .map((part) => part.textContent),
          );
        expect(cut).toEqual([]);
      };
      await fits();
      await atLargeText(page, fits);
    });

  test('shows an error and keeps the form when confirming fails', async ({page}) => {
    const attempts = countConfirmations(page.context());
    await errorReply(page, '**/auth/signup/verify', {
      body: {statusCode: 500, message: 'Verification service unavailable'},
    });

    await page.goto(verifyEmailUrl({email: 'retry@example.com', code: '123456'}));
    await verifyEmailForm(page).enterPassword(OTHER_PASSWORD);

    await expectSaidOnce(page, failureAtButton(page, "Couldn't confirm your email. Try again."));
    await verifyEmailForm(page).verify.click();
    await expect.poll(attempts).toBe(2);
  });

  test.describe('Signup Flow', () => {
    test('should show error for invalid verification code', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      const code = await EmailUtils.getVerificationCode(email);

      const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(code.length, '0');
      await verifyEmailForm(page).enterCode(wrongCode);
      await expectSaidOnce(
        page,
        page
          .getByRole('alert')
          .filter({hasText: 'This code is wrong or has expired. Check it, or ask for a new one.'}),
      );
      const {code: field} = verifyEmailForm(page);
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await field.press('Backspace');
      await expect(field).not.toHaveAttribute('aria-invalid');
    });

    test('sends a new code from the screen, without a session', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await EmailUtils.getVerificationCode(email);

      const {resend} = verifyEmailForm(page);
      await animationsSettled(page.locator('main'));
      const places = await watchPlaces(page.locator('h1'), page.locator('main button, main input'));
      await resend.press('Enter');

      await expectResent(resend);
      expect(await places()).toHaveLength(1);
      expect(await EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);
    });

    test('shows one error when a new code cannot be sent', async ({page}) => {
      await page.goto('/signup');
      await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await errorReply(page, '**/auth/signup/resend', {
        body: {statusCode: 500, message: 'Internal server error'},
      });

      await verifyEmailForm(page).resend.press('Enter');

      await expectSaidOnce(
        page,
        failureAtButton(page, "Couldn't send a new confirmation email. Try again."),
      );
      await expect(verifyEmailForm(page).resend).toBeEnabled();
      await expect(verifyEmailForm(page).resend).toBeFocused();
    });

    test('the emailed link goes on without a password while the sign-up tab is open, which then says it can be closed', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      const heard = await listenAsAnotherTab(context, email);
      const confirmations = countConfirmations(context);

      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await addDataPage(linkTab).setupArrived();
      await expect(linkTab.getByRole('heading', {level: 1})).toBeFocused();

      await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
      await expect(page.getByText('You can close this tab.')).toBeVisible();
      expect(confirmations()).toBe(1);
      expect(new Set((await heard()).flatMap(Object.keys))).toEqual(
        new Set(['tab', 'code', 'askedAt', 'says']),
      );

      await page.getByRole('link', {name: 'Wisp home'}).click();
      await home(page).arrived();
      await loginSettings(page).open();
      await expect(loginSettings(page).email).toContainText(email);
    });

    test('a link that asks for the password leaves the sign-up tab behind too', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      await page.reload();
      await expect(verifyEmailForm(page).password).toBeVisible();

      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await verifyEmailForm(linkTab).enterPassword(PASSWORD);
      await addDataPage(linkTab).setupArrived();

      await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
      await verifyEmailForm(page).continueHere.click();
      await addDataPage(page).setupArrived();
    });

    test('with two links and the sign-up tab confirming at once, one tab goes on and the others say so', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      const confirmations = countConfirmations(context);
      const confirm = await holdRequests(page, '**/auth/signup/verify');
      const links = [await context.newPage(), await context.newPage()];
      try {
        await Promise.all(links.map((link) => link.goto(verifyEmailUrl({email, code}))));
        for (const link of links) await expect(verifyEmailForm(link).confirming).toBeVisible();
      } finally {
        confirm();
      }

      const goesOn = (link: Page) => new URL(link.url()).pathname === '/add-data';
      await expect.poll(() => links.filter(goesOn).length).toBe(1);
      const leftBehind = links.find((link) => !goesOn(link))!;
      await expect(verifyEmailForm(leftBehind).confirmedElsewhere).toBeVisible();
      await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
      expect(confirmations()).toBe(1);
    });

    test('a typed code logs the person in although they leave the page meanwhile, and a link opened meanwhile says so', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      const confirm = await holdRequests(page, '**/auth/signup/verify');
      const linkTab = await context.newPage();
      try {
        await verifyEmailForm(page).enterCode(code);
        await page.getByRole('link', {name: 'Help', exact: true}).click();
        await expect(page).toHaveURL(/\/help$/);
        await linkTab.goto(verifyEmailUrl({email, code}));
        await expect(verifyEmailForm(linkTab).confirming).toBeVisible();
      } finally {
        confirm();
      }

      await addDataPage(page).setupArrived();
      await expect(verifyEmailForm(linkTab).confirmedElsewhere).toBeVisible();
    });

    test('a sign-up tab that could not learn it was confirmed elsewhere asks for the password on Back', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      await page.getByRole('link', {name: 'Help', exact: true}).click();
      await expect(page).toHaveURL(/\/help$/);
      await errorReply(page, `${API_URL}/accounts/me`);

      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      const triedToLearn = page.waitForResponse(`${API_URL}/accounts/me`);
      await verifyEmailForm(linkTab).enterPassword(PASSWORD);
      await addDataPage(linkTab).setupArrived();
      await triedToLearn;

      await page.goBack();
      await expect(verifyEmailForm(page).password).toBeVisible();
    });

    test('a link opened just as the sign-up tab went on says the email is confirmed', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      await verifyEmailForm(page).enterCode(code);
      await addDataPage(page).setupArrived();

      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
        .not.toBeNull();
      const linkTab = await context.newPage();
      await linkTab.addInitScript(() => localStorage.removeItem('wisp-offline-cache'));
      await errorReply(linkTab, `${API_URL}/accounts/me`, {status: 401});
      await linkTab.goto(verifyEmailUrl({email, code}));

      await expect(verifyEmailForm(linkTab).confirmedElsewhere).toBeVisible();

      const laterCode = String((Number(code) % 899_999) + 100_001);
      await linkTab.goto(verifyEmailUrl({email, code: laterCode}));
      await expect(verifyEmailForm(linkTab).password).toBeVisible();
    });

    for (const {place, tabToLogIn} of [
      {place: 'the sign-up tab', tabToLogIn: (page: Page) => page},
      {place: 'another tab', tabToLogIn: (page: Page) => page.context().newPage()},
    ])
      test(`logging out in ${place} ends the sign-up, so a link asks for the password`, async ({
        page,
        context,
      }) => {
        const {email, code} = await signUpIn(page);
        const confirmations = countConfirmations(context);
        const loggedIn = await tabToLogIn(page);
        await loggedIn.goto('/login');
        await loginForm(loggedIn).logIn(email, PASSWORD);
        await verifyEmailForm(loggedIn).signUpAgain.click();
        await expect(loggedIn).toHaveURL(/\/signup$/);

        const linkTab = await context.newPage();
        await linkTab.goto(verifyEmailUrl({email, code}));

        await expect(verifyEmailForm(linkTab).password).toBeVisible();
        expect(confirmations()).toBe(0);
      });

    test('logging out in another tab empties the open form, which then asks for the password', async ({
      page,
      context,
    }) => {
      const {email} = await signUpIn(page);
      const other = await context.newPage();
      await other.goto('/login');
      await loginForm(other).logIn(email, PASSWORD);
      await verifyEmailForm(other).signUpAgain.click();
      await expect(other).toHaveURL(/\/signup$/);

      const form = verifyEmailForm(page);
      await form.resend.click();
      await expectResent(form.resend);
      await expect(form.password).toHaveValue('');
      await expect.poll(() => EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);
      await form.code.fill(await EmailUtils.getVerificationCode(email));
      await form.enterPassword(PASSWORD);
      await addDataPage(page).setupArrived();
    });

    test('a session that ended on the server ends the sign-up, so a link asks for the password', async ({
      page,
      context,
    }) => {
      const {email, code} = await signUpIn(page);
      await page.goto('/login');
      await loginForm(page).logIn(email, PASSWORD);
      await expect(verifyEmailForm(page).signUpAgain).toBeVisible();
      await page.getByRole('link', {name: 'Help', exact: true}).click();
      await expect(page).toHaveURL(/\/help$/);
      const confirmations = countConfirmations(context);
      await context.clearCookies();

      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));

      await expect(verifyEmailForm(linkTab).password).toBeVisible();
      await expect(page).toHaveURL(LOGIN_PAGE);
      expect(confirmations()).toBe(0);
    });

    test('a link with a replaced code asks for the password, and one with the new code waits its turn and goes on', async ({
      page,
      context,
    }) => {
      const {email, code: replaced} = await signUpIn(page);
      await verifyEmailForm(page).resend.click();
      await expect.poll(() => EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);
      const code = await EmailUtils.getVerificationCode(email);
      expect(code).not.toBe(replaced);

      const confirm = await holdRequests(page, '**/auth/signup/verify');
      const [oldLink, newLink] = [await context.newPage(), await context.newPage()];
      try {
        await oldLink.goto(verifyEmailUrl({email, code: replaced}));
        await expect.poll(() => confirm.held.length).toBe(1);
        await newLink.goto(verifyEmailUrl({email, code}));
        await expect(verifyEmailForm(newLink).confirming).toBeVisible();
      } finally {
        confirm();
      }

      await expect(verifyEmailForm(oldLink).password).toBeVisible();
      await addDataPage(newLink).setupArrived();
      await expect(verifyEmailForm(oldLink).confirmedElsewhere).toBeVisible();
    });

    test('the newest sign-up answers a link, also from Help and after an earlier sign-up tab was used again', async ({
      page,
      context,
    }) => {
      const {email} = await signUpIn(page);
      const newer = await context.newPage();
      await newer.goto('/signup');
      await signupForm(newer).signUp({email, password: OTHER_PASSWORD});
      await expect(verifyEmailForm(newer).heading).toBeVisible();
      await expect.poll(() => EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);
      const code = await EmailUtils.getVerificationCode(email);
      await page.getByRole('link', {name: 'Help', exact: true}).click();
      await expect(page).toHaveURL(/\/help$/);
      await page.goBack();
      await expect(verifyEmailForm(page).heading).toBeVisible();

      await newer.getByRole('link', {name: 'Help', exact: true}).click();
      await expect(newer).toHaveURL(/\/help$/);

      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));

      await addDataPage(linkTab).setupArrived();
      await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
      await expect(sidebar(newer).settings).toBeVisible();
      await newer.goBack();
      await home(newer).arrived();
    });

    test('a sign-up tab that wakes after someone else logged in leaves them logged in', async ({
      page,
      context,
      request,
    }) => {
      const other = await createVerifiedAccount(request);
      const wake = await sleepsUntilWoken(page);
      const {email, code} = await signUpIn(page);
      const confirmations = countConfirmations(context);
      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await expect(verifyEmailForm(linkTab).password).toBeVisible();
      const theirs = await context.newPage();
      await theirs.goto('/login');
      await loginForm(theirs).logIn(other.email, other.password);
      await home(theirs).arrived();

      const checked = page.waitForResponse(`${API_URL}/accounts/me`);
      await wake();
      expect((await checked).status()).toBe(200);

      await theirs.reload();
      await home(theirs).arrived();
      await loginSettings(theirs).open();
      await expect(loginSettings(theirs).email).toContainText(other.email);
      expect(confirmations()).toBe(0);
    });

    test('a link asks for the password when the open tab signed up with another address', async ({
      page,
      context,
    }) => {
      await signUpIn(page);
      const confirmations = countConfirmations(context);
      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email: EmailUtils.uniqueAddress(), code: '123456'}));
      await expect(verifyEmailForm(linkTab).password).toBeVisible();
      await expect(verifyEmailForm(page).heading).toBeVisible();
      expect(confirmations()).toBe(0);
    });

    test('a link is refused with the password of an earlier sign-up, then asks for the newer one', async ({
      page,
      context,
      browser,
    }) => {
      const {email} = await signUpIn(page);
      const elsewhere = await browser.newContext();
      try {
        const later = await elsewhere.newPage();
        await later.goto('/signup');
        await signupForm(later).signUp({email, password: OTHER_PASSWORD});
        await expect(verifyEmailForm(later).heading).toBeVisible();
        await EmailUtils.countEmailsByRecipient(email, 2);
        const code = await EmailUtils.getVerificationCode(email);

        const linkTab = await context.newPage();
        await linkTab.goto(verifyEmailUrl({email, code}));
        await verifyEmailForm(linkTab).enterPassword(OTHER_PASSWORD);
        await addDataPage(linkTab).setupArrived();
        await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
      } finally {
        await elsewhere.close();
      }
    });

    test('a link asks for the password while the sign-up tab sleeps, and goes on by itself once it wakes', async ({
      page,
      context,
    }) => {
      const wake = await sleepsUntilWoken(page);
      const {email, code} = await signUpIn(page);
      const linkTab = await context.newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await expect(verifyEmailForm(linkTab).confirming).toBeVisible();
      await expect(verifyEmailForm(linkTab).password).toBeVisible();

      await wake();
      await addDataPage(linkTab).setupArrived();
      await expect(verifyEmailForm(page).confirmedElsewhere).toBeVisible();
    });
  });

  test('a tab logged in before the email is confirmed elsewhere goes to login, and logging in opens Home', async ({
    page,
    request,
  }) => {
    await page.goto('/signup');
    const email = await signupForm(page).signUp();
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await page.goto('/login');
    await loginForm(page).logIn(email, PASSWORD);
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await expect(verifyEmailForm(page).signUpAgain).toBeVisible();

    const confirmed = await request.post(`${API_URL}/auth/signup/verify`, {
      data: {
        email,
        code: await EmailUtils.getVerificationCode(email),
        password: PASSWORD,
      } satisfies EmailVerifyRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(confirmed.status()).toBe(200);
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
    );

    await expect(page).toHaveURL(/\/login$/);
    await expect(loginForm(page).heading).toBeVisible();
    await loginForm(page).submitWith(email, PASSWORD);
    await home(page).arrived();
    await sidebar(page).settings.click();
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    await expect(preferencesSettings(page).timeZone).toBeVisible();
  });

  test.describe('Invalid URL Search Params', () => {
    test.describe('Authenticated + Verified', () => {
      test('should redirect to Home with "already confirmed" toast for valid but incorrect params', async ({
        page,
        freshAccount: _account,
      }) => {
        await page.goto(verifyEmailUrl({email: EmailUtils.uniqueAddress(), code: '000000'}));

        await expect(page.getByText('Your email is already confirmed')).toBeVisible();
        await home(page).arrived();
      });

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should redirect to Home with "already confirmed" for ${name}`, async ({
          page,
          freshAccount: _account,
        }) => {
          await page.goto(verifyEmailUrl(params));
          await expect(page.getByText('Your email is already confirmed')).toBeVisible();
          await home(page).arrived();
        });
      }
    });

    test.describe('Authenticated + Unverified', () => {
      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should not navigate away from /verify-email for ${name}`, async ({
          page,
          unverifiedAccount: _account,
        }) => {
          await page.goto(verifyEmailUrl(params));
          await expect(page).toHaveURL(/\/verify-email/);
          await expect(verifyEmailForm(page).heading).toBeVisible();
        });
      }
    });

    test.describe('Unauthenticated', () => {
      test('a link opened in another browser asks for the password, says so at the field when it is empty, and refuses a wrong one', async ({
        page,
        browser,
      }) => {
        await page.goto('/signup');
        const email = await signupForm(page).signUp();
        const code = await EmailUtils.getVerificationCode(email);
        const otherBrowser = await browser.newContext();
        try {
          const otherPage = await otherBrowser.newPage();
          await otherPage.goto(verifyEmailUrl({email, code}));

          const form = verifyEmailForm(otherPage);
          const missing = otherPage.getByRole('alert').filter({hasText: 'Enter your password.'});
          const place = await boxOf(form.password);
          await form.verify.click();
          await expectSaidOnce(otherPage, missing);
          await expect(form.password).toBeFocused();
          await expect(form.password).toHaveAccessibleDescription('Enter your password.');
          expect(await boxOf(form.password)).toEqual(place);

          await form.password.fill(OTHER_PASSWORD);
          await expect(missing).toHaveCount(0);
          await form.verify.click();
          await expectSaidOnce(
            otherPage,
            otherPage.getByRole('alert').filter({
              hasText:
                'The code or password is wrong, or the code has expired. Check both, or ask for a new code.',
            }),
          );
          await expect(form.code).toBeFocused();
        } finally {
          await otherBrowser.close();
        }
      });

      for (const {name, params, hasEmail} of invalidEmailVerifySearchParams) {
        if (hasEmail) {
          test(`asks for the code and password for ${name}`, async ({page}) => {
            await page.goto(verifyEmailUrl(params));
            await expect(page).toHaveURL(/\/verify-email/);
            await expect(verifyEmailForm(page).heading).toBeVisible();
            await expect(verifyEmailForm(page).password).toBeVisible();
          });
        } else {
          test(`should redirect to Login with "This link doesn't work or has expired" for ${name}`, async ({
            page,
          }) => {
            await page.goto(verifyEmailUrl(params));
            await expect(page).toHaveURL('/login');
            await expect(loginForm(page).email).toBeVisible();
            await expect(page.getByText("This link doesn't work or has expired")).toBeVisible();
            expect(
              await countAfterToasts(page, page.getByText("This link doesn't work or has expired")),
            ).toBe(1);
          });
        }
      }
    });

    test('a logged-in tab signs up again by logging out first', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await page.goto('/login');
      await loginForm(page).logIn(email, PASSWORD);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();

      await verifyEmailForm(page).signUpAgain.click();
      await page.waitForURL(/\/signup$/);
      await expect(signupForm(page).email).toBeVisible();
    });
  });
});
