import type {Locator, Page} from '@playwright/test';
import {AUTH_ERROR_COPY, type Account, type PendingEmailChange} from '@wisp/contracts';

import {
  API_URL,
  type TestAccount,
  createUnverifiedAccount,
  expect,
  loginForm,
  loginSettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  stackSetting,
} from '../../utils/api-mocks';
import {LONG_EMAIL, brokenWords, expectLongEmailFits} from '../../utils/broken-words';
import {requestsAnswered, runClock} from '../../utils/clock';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled, atLargeText, boxOf, linesOf} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import {expectAskedAgain} from '../../utils/settings';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const emailForm = (page: Page) => page.getByRole('dialog', {name: 'Change email', exact: true});

const bottomOf = async (part: Locator) => {
  const {y, height} = await boxOf(part);
  return y + height;
};

const mockWaiting = (page: Page, email: string | null) =>
  mockApi<PendingEmailChange>(page, '**/auth/change-email', {
    pending: email ? {email, expiresAt: new Date(Date.now() + 3_600_000).toISOString()} : null,
  });

test.describe('Account Settings: Email change', () => {
  test('Change email opens under its title, and Close leaves the email as it was', async ({
    page,
    freshAccount,
  }) => {
    const newEmail = EmailUtils.uniqueAddress().toLowerCase();
    const form = emailForm(page);

    await page.goto('/settings/login');
    await loginSettings(page).changeEmail.click();
    await expect(form.getByRole('heading', {name: 'Change email', exact: true})).toBeVisible();
    await expect(form).toContainText(freshAccount.email);
    await expect(loginSettings(page).newEmail).toBeFocused();
    await page.keyboard.type(newEmail);
    await settingsDialog(page).closeForm.click();
    await expect(form).toBeHidden();
    await expect(loginSettings(page).changeEmail).toBeFocused();
    await expect(loginSettings(page).email).toContainText(freshAccount.email);
  });

  test('a change of email keeps the old one until the emailed link completes it', async ({
    page,
    freshAccount,
  }) => {
    const newEmail = EmailUtils.uniqueAddress().toLowerCase();
    await loginSettings(page).requestEmailChange(newEmail, freshAccount.password);
    await expect(loginSettings(page).emailForm.getByText(newEmail, {exact: true})).toBeVisible();
    await loginSettings(page).emailForm.getByRole('button', {name: 'Done'}).click();
    await expect(emailForm(page)).toBeHidden();
    await expect(loginSettings(page).email).toContainText(freshAccount.email);

    const message = await EmailUtils.findEmailByRecipient(newEmail);
    await page.goto(EmailUtils.extractEmailChangeLink(message?.Text));

    await page.waitForURL('/settings/login');
    await expect(page.getByText('Email changed', {exact: true})).toBeVisible();
    await expect(loginSettings(page).email).toContainText(newEmail);
  });

  test('a change finished or cancelled in another tab shows on returning to this one', async ({
    page,
    context,
    freshAccount,
  }) => {
    const {email, waitingEmail, emailForm: form} = loginSettings(page);
    const cancelled = EmailUtils.uniqueAddress().toLowerCase();
    await loginSettings(page).requestEmailChange(cancelled, freshAccount.password);
    await form.getByRole('button', {name: 'Done'}).click();
    await expect(waitingEmail).toContainText(cancelled);
    const other = await context.newPage();
    await other.goto('/settings/login');
    await loginSettings(other).cancelChange.click();
    await expect(loginSettings(other).waitingEmail).toBeHidden();
    await refocus(page);
    await expect(waitingEmail).toBeHidden();
    await expect(email).toContainText(freshAccount.email);

    const finished = EmailUtils.uniqueAddress().toLowerCase();
    await loginSettings(page).requestEmailChange(finished, freshAccount.password);
    await form.getByRole('button', {name: 'Done'}).click();
    await expect(waitingEmail).toContainText(finished);
    const message = await EmailUtils.findEmailByRecipient(finished);
    await other.goto(EmailUtils.extractEmailChangeLink(message?.Text));
    await expect(loginSettings(other).email).toContainText(finished);
    await refocus(page);
    await expect(waitingEmail).toBeHidden();
    await expect(email).toContainText(finished);
  });

  test('a waiting change goes when its link expires, and offline the form says that sending needs a connection', async ({
    page,
    freshAccount,
  }) => {
    const now = new Date('2026-10-20T12:00:00.000Z');
    await page.clock.install({time: now});
    await mockApi<PendingEmailChange>(page, '**/auth/change-email', {
      pending: {
        email: 'new@example.com',
        expiresAt: new Date(now.getTime() + 60_000).toISOString(),
      },
    });
    await page.goto('/settings/login');
    const {email, waitingEmail, changeEmail, emailForm: form} = loginSettings(page);
    await expect(waitingEmail).toContainText('new@example.com');
    await mockApi<PendingEmailChange>(page, '**/auth/change-email', {pending: null});
    await runClock(page, 62_000);
    await expect(waitingEmail).toBeHidden();
    await expect(email).toContainText(freshAccount.email);

    await changeEmail.click();
    await page.context().setOffline(true);
    await expect(form.getByRole('button', {name: /^Offline\s· Connect to send$/})).toBeDisabled();
  });

  test('should finish the change after logging in from a logged-out link', async ({
    page,
    freshAccount,
  }) => {
    const newEmail = EmailUtils.uniqueAddress().toLowerCase();
    await loginSettings(page).requestEmailChange(newEmail, freshAccount.password);
    await expect(loginSettings(page).emailForm.getByText(newEmail, {exact: true})).toBeVisible();

    const message = await EmailUtils.findEmailByRecipient(newEmail);
    await page.context().clearCookies();
    await page.goto(EmailUtils.extractEmailChangeLink(message?.Text));

    await expect(page.getByText('Log in to finish changing your email.')).toBeVisible();
    await page.waitForURL(LOGIN_PAGE);
    await loginForm(page).email.fill(freshAccount.email);
    await loginForm(page).password.fill(freshAccount.password);
    await loginForm(page).submit.click();

    await page.waitForURL('/settings/login');
    await expect(page.getByText('Email changed', {exact: true})).toBeVisible();
    await expect(loginSettings(page).email).toContainText(newEmail);
  });

  test('a waiting change shows under Email from the moment it is sent, also after a reload, until it is cancelled, and its link then stops working', async ({
    page,
    freshAccount,
  }) => {
    const newEmail = EmailUtils.uniqueAddress().toLowerCase();
    const {email, changeEmail, waitingEmail, cancelChange} = loginSettings(page);
    await loginSettings(page).requestEmailChange(newEmail, freshAccount.password);
    await loginSettings(page).emailForm.getByRole('button', {name: 'Done'}).click();
    await expect(waitingEmail).toContainText(newEmail);
    await expect(waitingEmail).toContainText(
      /Waiting for confirmation until (\d+\s\w+,\s)?\d\d:\d\d/,
    );
    const link = EmailUtils.extractEmailChangeLink(
      (await EmailUtils.findEmailByRecipient(newEmail))?.Text,
    );

    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .toContain(`"email":"${newEmail}"`);
    const reading = await holdRequests(page, '**/auth/change-email');
    try {
      await page.reload();
      await expect(waitingEmail).toContainText(newEmail);
    } finally {
      reading();
    }
    await page.unroute('**/auth/change-email');

    const cancelling = await holdRequests(page, '**/auth/change-email', {method: 'DELETE'});
    const before = await boxOf(waitingEmail);
    try {
      await cancelChange.click();
      await expect(cancelChange).toHaveAccessibleName('Cancelling…');
      expect(await boxOf(waitingEmail)).toEqual(before);
    } finally {
      cancelling();
    }
    await expect(waitingEmail).toBeHidden();
    await expect(changeEmail).toBeFocused();
    await page.reload();
    await expect(loginSettings(page).twoFactor).toBeVisible();
    await expect(waitingEmail).toBeHidden();

    await page.goto(link);
    await expect(toasts(page)).toContainText(AUTH_ERROR_COPY.email_change_link_invalid.title);
    await page.goto('/settings/login');
    await expect(email).toContainText(freshAccount.email);
  });

  test('at 320px a long email address stays inside the form, the sent message and both rows', async ({
    page,
    freshAccount,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    const {emailForm: form, changeEmail, waitingEmail} = loginSettings(page);
    await loginSettings(page).requestEmailChange(LONG_EMAIL, freshAccount.password);
    await expect(loginSettings(page).emailSent).toBeVisible();
    await animationsSettled(form);
    await expectLongEmailFits(page, form);

    await stackSetting(page, `${API_URL}/accounts/me`, async (route) => {
      const response = await route.fetch();
      const account = (await response.json()) as Account;
      await fulfillJson<Account>(route, {...account, email: LONG_EMAIL}, response);
    });
    await mockWaiting(page, `new.${LONG_EMAIL}`);
    await page.goto('/settings/login');
    await expect(waitingEmail).toBeVisible();
    await expectLongEmailFits(page, page.getByRole('main'), 2);

    await changeEmail.click();
    await expect(form).toBeVisible();
    await animationsSettled(form);
    await expectLongEmailFits(page, form);
  });

  for (const width of [320, 390, 1440])
    test(`at ${width}px an email address breaks only between words, and a cancel that fails or can't be sent keeps the waiting change, says why in its line and moves nothing`, async ({
      page,
      freshAccount,
    }) => {
      await page.setViewportSize({width, height: 900});
      const {waitingEmail, cancelChange} = loginSettings(page);
      await loginSettings(page).requestEmailChange('next@example.com', freshAccount.password);
      const sentTo = loginSettings(page).emailForm.getByText('next@example.com', {exact: true});
      await expect(sentTo).toBeVisible();
      await atLargeText(page, async () => expect(await brokenWords(sentTo)).toEqual([]));
      await loginSettings(page).emailForm.getByRole('button', {name: 'Done'}).click();
      await expect(waitingEmail).toBeVisible();
      const addresses = page.getByText(/@example\.com$/);
      await expect(addresses).toHaveCount(2);
      await atLargeText(page, async () => expect(await brokenWords(addresses)).toEqual([]));
      const before = await boxOf(waitingEmail);
      for (const {status, says} of [
        {status: 500, says: "Couldn't cancel the change. Try again."},
        {status: 429, says: /^Too many requests\./},
      ]) {
        const release = await holdRequests(page, '**/auth/change-email', {
          method: 'DELETE',
          then: (route) => fulfillError(route, status),
        });
        try {
          await cancelChange.click();
          await expect(cancelChange).toHaveAccessibleName('Cancelling…');
        } finally {
          release();
        }
        await expect(waitingEmail.getByRole('alert')).toHaveText(says);
        await expect(cancelChange).toHaveAccessibleName('Try again');
        expect(await linesOf(waitingEmail.getByRole('alert'))).not.toContain('again.');
        expect(await boxOf(waitingEmail)).toEqual(before);
        expect(await countAfterToasts(page, toasts(page))).toBe(0);
        await page.unroute('**/auth/change-email');
      }

      await page.reload();
      await expect(waitingEmail).toContainText('Waiting for confirmation');
      await page.context().setOffline(true);
      await expect(waitingEmail).toContainText(/Offline\s· Connect to cancel/);
      await expect(cancelChange).toHaveAttribute('aria-disabled', 'true');
      expect(await boxOf(waitingEmail)).toEqual(before);
    });

  test('Login and security says nothing about a check for a waiting email change that fails, and the Email form checks again and says when it cannot know', async ({
    page,
    freshAccount,
  }) => {
    const {email, twoFactor, changeEmail, emailForm: form, newEmail} = loginSettings(page);
    const release = await holdRequests(page, '**/auth/change-email', {
      then: (route) => fulfillError(route, 500),
    });
    try {
      await page.goto('/settings/login');
      await expect(email).toContainText(freshAccount.email);
      await expect(twoFactor).toBeHidden();
    } finally {
      release();
    }
    await expect(twoFactor).toBeVisible();
    await expect.poll(() => release.held.length).toBe(2);
    await expect(settingsDialog(page).root.getByRole('alert').filter({hasText: /./})).toHaveCount(
      0,
    );

    await changeEmail.click();
    const unknown = form.getByText("Couldn't check if an email change is already waiting.");
    await expect(unknown).toBeVisible();
    await newEmail.fill('next@example.com');
    await page.unroute('**/auth/change-email');
    await form.getByRole('button', {name: 'Try again'}).click();
    await expect(unknown).toBeHidden();
    await expect(newEmail).toHaveValue('next@example.com');
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await expect(twoFactor).toBeVisible();
  });

  for (const width of [320, 390, 1480])
    test(`at ${width}px, a check that fails says so under the title of the Email form, moves nothing, and New email fills in the waiting address once it succeeds`, async ({
      page,
      freshAccount: _account,
    }) => {
      const {emailForm: form, newEmail, sendLink} = loginSettings(page);
      await page.setViewportSize({width, height: 800});
      const releaseCheck = await holdRequests(page, '**/auth/change-email', {
        then: (route) => fulfillError(route, 500),
      });
      const unknown = form.getByText("Couldn't check if an email change is already waiting.");
      const places = async () => [await boxOf(newEmail), await boxOf(sendLink)];
      let before: Awaited<ReturnType<typeof places>>;
      try {
        await page.goto('/settings/login?form=change-email');
        await expect(newEmail).toBeVisible();
        await animationsSettled(form);
        before = await places();
        await expect(unknown).toBeHidden();
      } finally {
        releaseCheck();
      }
      await expect(unknown).toBeVisible();
      expect(await places()).toEqual(before);
      await expect(newEmail).toBeEmpty();
      expect(await bottomOf(unknown)).toBeLessThanOrEqual((await boxOf(newEmail)).y);

      const tryAgain = form.getByRole('button', {name: 'Try again'});
      await newEmail.press('Shift+Tab');
      await expect(tryAgain).toBeFocused();
      const releaseAgain = await holdRequests(page, '**/auth/change-email', {
        then: (route) => fulfillError(route, 500),
      });
      try {
        await page.keyboard.press('Enter');
        await expect(form.getByRole('button', {name: 'Trying again…'})).toBeFocused();
      } finally {
        releaseAgain();
      }
      await expect(tryAgain).toBeFocused();
      expect(await places()).toEqual(before);

      await page.unroute('**/auth/change-email');
      await mockWaiting(page, 'next@example.com');
      await page.keyboard.press('Enter');
      await expect(newEmail).toHaveValue('next@example.com');
      await expect(newEmail).toBeFocused();
      expect(await places()).toEqual(before);
    });

  test('New email follows the newest waiting address until someone types', async ({
    page,
    freshAccount: _account,
  }) => {
    const {newEmail} = loginSettings(page);
    const readAgain = async () => {
      const read = page.waitForResponse('**/auth/change-email');
      await refocus(page);
      await read;
      await requestsAnswered(page);
    };
    await mockWaiting(page, 'first@example.com');
    await page.goto('/settings/login?form=change-email');
    await expect(newEmail).toHaveValue('first@example.com');

    await mockWaiting(page, 'second@example.com');
    await readAgain();
    await expect(newEmail).toHaveValue('second@example.com');

    await mockWaiting(page, null);
    await readAgain();
    await expect(newEmail).toHaveValue('');
    await newEmail.fill('typed@example.com');
    await mockWaiting(page, 'third@example.com');
    await readAgain();
    await expect(newEmail).toHaveValue('typed@example.com');

    await newEmail.fill('');
    await mockWaiting(page, 'fourth@example.com');
    await readAgain();
    await expect(newEmail).toHaveValue('');
  });

  for (const {how, goBack} of [
    {how: 'Escape', goBack: (page: Page) => page.keyboard.press('Escape')},
    {how: 'a press outside', goBack: (page: Page) => page.mouse.click(5, 5)},
  ])
    test(`should go back to the empty form with ${how}`, async ({page, freshAccount}) => {
      const newEmail = EmailUtils.uniqueAddress().toLowerCase();
      const profile = loginSettings(page);
      await page.goto('/settings/login');
      await profile.changeEmail.click();
      await profile.newEmail.fill(newEmail);
      await profile.emailPassword.fill(freshAccount.password);
      await profile.sendLink.click();
      await expect(profile.emailForm.getByText(newEmail, {exact: true})).toBeVisible();
      await expect(profile.emailForm.getByRole('button', {name: 'Done'})).toBeFocused();

      await goBack(page);

      await expect(profile.newEmail).toBeFocused();
      await expect(profile.newEmail).toBeEmpty();
      await expect(profile.emailPassword).toBeEmpty();
    });

  test('keeps the form while sending, and opened again asks for the password with the waiting address filled in', async ({
    page,
    freshAccount,
  }) => {
    const release = await holdRequests(page, '**/auth/change-email/request');

    await page.goto('/settings/login');
    await loginSettings(page).changeEmail.click();
    await loginSettings(page).newEmail.fill(`pending-${freshAccount.email}`);
    await loginSettings(page).emailPassword.fill(freshAccount.password);
    await loginSettings(page).sendLink.click();
    await expect.poll(() => release.held.length).toBe(1);
    try {
      await expect(emailForm(page).getByRole('button', {name: 'Sending…'})).toBeDisabled();
      await expect(settingsDialog(page).closeForm).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await expect(emailForm(page)).toBeVisible();
    } finally {
      release();
    }
    await expect(loginSettings(page).emailSent).toBeVisible();
    await loginSettings(page).emailForm.getByRole('button', {name: 'Done'}).click();
    await expect(loginSettings(page).waitingEmail).toContainText(`pending-${freshAccount.email}`);
    await loginSettings(page).changeEmail.click();
    await expect(loginSettings(page).newEmail).toHaveValue(`pending-${freshAccount.email}`);
    await expect(loginSettings(page).emailPassword).toBeFocused();
    await expect(loginSettings(page).emailPassword).toBeEmpty();
    await expect(loginSettings(page).emailSent).toBeHidden();
  });

  for (const {name, viewport} of [
    {name: 'desktop', viewport: {width: 1280, height: 900}},
    {name: 'mobile', viewport: {width: 390, height: 844}},
  ]) {
    test.describe(`${name} form actions`, () => {
      test.use({viewport});

      test('has one button beside Close, over the full width, before and after sending', async ({
        page,
        freshAccount,
      }) => {
        await page.goto('/settings/login');
        await loginSettings(page).changeEmail.click();
        await expect(emailForm(page)).toBeVisible();
        await animationsSettled(emailForm(page));
        await expect(emailForm(page).locator('button', {hasText: /./})).toHaveText([
          /^Send confirmation link/,
        ]);
        const input = await boxOf(loginSettings(page).newEmail.locator('xpath=..'));
        const send = await boxOf(loginSettings(page).sendLink);
        expect(Math.abs(send.width - input.width)).toBeLessThan(1);

        await loginSettings(page).newEmail.fill(`new-${freshAccount.email}`);
        await loginSettings(page).emailPassword.fill(freshAccount.password);
        await loginSettings(page).sendLink.click();
        await expect(loginSettings(page).emailSent).toBeVisible();
        await expect
          .poll(async () => {
            const done = await boxOf(
              loginSettings(page).emailForm.getByRole('button', {name: 'Done'}),
            );
            return Math.abs(done.x - input.x) < 1 && Math.abs(done.width - input.width) < 1;
          })
          .toBe(true);
      });
    });
  }

  test.describe('Validation errors', () => {
    const ownPassword = (account: TestAccount) => account.password;
    for (const {name, email, password = ownPassword, error} of [
      {
        name: 'new email is the same as the current one',
        email: (account: TestAccount) => account.email,
        error: 'This is already your email.',
      },
      {
        name: 'new email is the current one with different casing',
        email: (account: TestAccount) => account.email.toUpperCase(),
        error: 'This is already your email.',
      },
      {
        name: 'invalid email format',
        email: () => 'not-an-email',
        error: 'Enter an email address, such as user@example.com.',
      },
      {
        name: 'the current password is missing',
        email: () => 'missing-password@example.com',
        password: () => '',
        error: 'Enter your current password.',
      },
    ]) {
      test(`should show an inline error when ${name}`, async ({page, freshAccount}) => {
        await loginSettings(page).requestEmailChange(email(freshAccount), password(freshAccount));

        await expect(page.getByText(error)).toBeVisible();
        expect(await countAfterToasts(page, page.getByText(error))).toBe(1);
        await expect(loginSettings(page).newEmail).toHaveValue(email(freshAccount));
        await expect(loginSettings(page).emailSent).toBeHidden();
      });
    }

    test('a wrong current password is reported once and asked for again, and the right one sends the link', async ({
      page,
      freshAccount,
    }) => {
      const profile = loginSettings(page);
      const wrong = 'That password is wrong. Enter your current password.';
      const newEmail = EmailUtils.uniqueAddress().toLowerCase();
      await profile.requestEmailChange(newEmail, 'example-wrong-password');
      await expectAskedAgain(profile.emailPassword, wrong);
      await expect(profile.newEmail).toHaveValue(newEmail);

      await profile.emailPassword.fill(freshAccount.password);
      await profile.sendLink.click();
      await expect(profile.emailSent).toBeVisible();
    });

    test('shows one error and keeps the form when sending the link fails', async ({
      page,
      freshAccount,
    }) => {
      await errorReply(page, '**/auth/change-email/request', {
        body: {statusCode: 500, message: 'Internal server error'},
      });
      const email = 'server-error@example.com';

      await loginSettings(page).requestEmailChange(email, freshAccount.password);

      await expect(emailForm(page).getByRole('alert').filter({hasText: /./})).toHaveText(
        "Couldn't send the link. Try again.",
      );
      expect(
        await countAfterToasts(page, page.getByText("Couldn't send the link. Try again.")),
      ).toBe(1);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await expect(loginSettings(page).newEmail).toHaveValue(email);
    });

    test("an address another account uses gets the same 'check your inbox' screen", async ({
      page,
      request,
      freshAccount,
    }) => {
      const other = await createUnverifiedAccount(request);
      await loginSettings(page).requestEmailChange(
        other.email.toUpperCase(),
        freshAccount.password,
      );

      await expect(loginSettings(page).emailSent).toBeVisible();
    });
  });
});
