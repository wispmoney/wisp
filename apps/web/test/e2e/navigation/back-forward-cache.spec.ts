import type {BrowserContext, Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  type TestAccount,
  accountsPage,
  createVerifiedAccount,
  expect,
  home,
  logIn,
  loginForm,
  loginSettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {transactionDetails} from '../../parts/transaction-details';
import {
  errorReply,
  holdRequests,
  loseConnection,
  outsideService,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {documentRequests} from '../../utils/documents';
import {readSavedData, serverSessionStatus} from '../../utils/saved-data';
import {LOGIN_PAGE} from '../../utils/url';

const loginPath = '/settings/login';
const elsewhere = 'https://elsewhere.example/';
const RESTORES_KEY = 'e2e:back-forward-restores';

const firstBankAccount = 'First owner account';
const secondBankAccount = 'Second owner account';

const isApi = (path: string) => (url: URL) => url.origin === API_URL && url.pathname === path;

async function recordRestores(context: BrowserContext) {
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
}

async function signInAsAnother(page: Page) {
  const account = await createVerifiedAccount(page.request);
  await logIn(page.request, account);
  return account;
}

async function endSession(page: Page) {
  const loggedOut = await page.request.post(`${API_URL}/auth/logout`, {
    headers: APP_ORIGIN_HEADERS,
  });
  expect(loggedOut.ok()).toBe(true);
}

/** Playwright: only its branded Chrome restores a page from the back-forward cache. */
async function expectRestoredHiddenByChrome(page: Page) {
  const restores = await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY);
  expect(JSON.parse(restores ?? '[]')).toEqual(
    test.info().project.name === 'chrome' ? ['hidden'] : [],
  );
}

async function openLogin(page: Page, account: TestAccount) {
  await page.goto(loginPath);
  await expect(loginSettings(page).email).toContainText(account.email);
}

async function leaveWisp(page: Page) {
  await outsideService(page, elsewhere, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Another site</h1>'}),
  );
  await page.goto(elsewhere);
  await expect(page.getByRole('heading', {name: 'Another site'})).toBeVisible();
}

test.use({serviceWorkers: 'block'});

test('Back to Wisp loads it again on Home as the account signed in now, leaving its other tabs alone', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  await recordRestores(context);
  const documents = documentRequests(page);
  await openLogin(page, firstAccount);
  await leaveWisp(page);

  const secondAccount = await signInAsAnother(page);
  const otherTab = await context.newPage();
  await openLogin(otherTab, secondAccount);

  await page.goBack({waitUntil: 'commit'});
  await expect(page).toHaveURL('/');
  await loginSettings(page).open();
  await expect(loginSettings(page).email).toContainText(secondAccount.email);
  await expect(page.getByText(firstAccount.email)).toHaveCount(0);
  expect(documents).toEqual([loginPath, '/', loginPath]);
  await expectRestoredHiddenByChrome(page);

  await otherTab.bringToFront();
  await expect(otherTab).toHaveURL(loginPath);
  await expect(loginSettings(otherTab).email).toContainText(secondAccount.email);
});

test('Back to Wisp on a phone shows the open details again, and closing them returns to Home', async ({
  context,
  page,
  bankData,
}) => {
  await recordRestores(context);
  await page.setViewportSize({width: 390, height: 700});
  await bankData(standingOutHome());
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/');
  const row = home(page)
    .latest.getByRole('link', {name: /Example Gym/})
    .first();
  await row.click();
  const details = transactionDetails(page);
  await details.aroundRows.filter({hasText: '27 Oct'}).click();
  await expect(details.facts).toContainText('27 Oct');
  const documents = documentRequests(page);
  await leaveWisp(page);

  await page.goBack({waitUntil: 'commit'});
  await expect(details.facts).toContainText('27 Oct');
  await details.back.click();
  await expect(details.facts).toContainText('3 Nov');
  await page.goForward({waitUntil: 'commit'});
  await expect(details.facts).toContainText('27 Oct');
  await details.close.click();
  await expect(page).toHaveURL('/');
  await expect(details.root).toHaveCount(0);
  await expect(row).toBeFocused();
  expect(documents).toEqual(['/', '/']);
  await expectRestoredHiddenByChrome(page);
});

test('Back to Wisp as another account never shows the data saved for the account it left', async ({
  context,
  page,
  bankData,
}) => {
  await recordRestores(context);
  await bankData({accounts: [{alias: firstBankAccount}]});
  let holdingSecond = false;
  let releaseSecond!: () => void;
  const secondHeld = new Promise<void>((resolve) => (releaseSecond = resolve));
  await routeBankConnectionsApi(page, async (route) => {
    if (holdingSecond) await secondHeld;
    await route.fallback();
  });

  await page.goto('/accounts');
  await expect(accountsPage(page).account(firstBankAccount)).toBeVisible();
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

  const secondAccount = await signInAsAnother(page);
  await bankData({accounts: [{alias: secondBankAccount}]});
  holdingSecond = true;
  const askingForSecond = page.waitForRequest(
    (request) => request.resourceType() === 'fetch' && request.url().endsWith('/bank-connections'),
  );
  try {
    await page.goBack({waitUntil: 'commit'});
    await askingForSecond;
    await expect(page).toHaveURL('/');
    await expect(sidebar(page).navigation).toBeVisible();
    await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  } finally {
    releaseSecond();
  }
  await sidebar(page).link('Accounts').click();
  await expect(accountsPage(page).account(secondBankAccount)).toBeVisible();
  await expect(page.getByText(firstBankAccount)).toHaveCount(0);
  expect(afterLeaving[0]).toBe('document /accounts');
  await expectRestoredHiddenByChrome(page);
  await loginSettings(page).open();
  await expect(loginSettings(page).email).toContainText(secondAccount.email);
  await expect(loginSettings(page).email).toContainText(secondAccount.email);
});

test('Back to Wisp after its session ended opens login', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  await recordRestores(context);
  await openLogin(page, firstAccount);
  await leaveWisp(page);

  await endSession(page);
  await page.goBack({waitUntil: 'commit'});
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(page.getByText(firstAccount.email)).toHaveCount(0);
  await expectRestoredHiddenByChrome(page);
});

test('a page kept for Back leaves the saved data other tabs use alone', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  await recordRestores(context);
  const otherTab = await context.newPage();
  await openLogin(otherTab, firstAccount);
  await openLogin(page, firstAccount);
  const documents = documentRequests(page);

  // Browsers: a page frozen in the back-forward cache can be handed storage events it missed when restored.
  const keptWhileLeft = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    window.dispatchEvent(
      new StorageEvent('storage', {key: 'wisp-logout-signal', newValue: 'elsewhere'}),
    );
    const kept = localStorage.getItem('wisp-offline-cache') !== null;
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
    return kept;
  });
  expect(keptWhileLeft).toBe(true);

  await expect.poll(() => documents).toEqual([loginPath]);
  await expect(loginSettings(page).email).toContainText(firstAccount.email);
  await otherTab.bringToFront();
  await expect(otherTab).toHaveURL(loginPath);
  await expect(loginSettings(otherTab).email).toContainText(firstAccount.email);
  expect(await otherTab.evaluate(() => localStorage.getItem('wisp-offline-cache'))).not.toBeNull();
});

const isLogout = isApi('/auth/logout');

async function refuseToSaveLogout(page: Page) {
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
}

async function logInOnAnotherTab(context: BrowserContext, page: Page) {
  const otherTab = await context.newPage();
  await otherTab.goto('/login');
  await expect(loginForm(otherTab).heading).toBeVisible();
  const {email, password} = await createVerifiedAccount(page.request);
  await loginForm(otherTab).submitWith(email, password);
  await loginSettings(otherTab).open();
  await expect(loginSettings(otherTab).email).toContainText(email);
  return {otherTab, email};
}

for (const {failure, retryWithin, failLogouts} of [
  {
    failure: 'unreachable',
    retryWithin: 15_000,
    failLogouts: (context: BrowserContext, when: () => boolean) =>
      loseConnection(context, isLogout, {when}),
  },
  {
    failure: 'answering with an error',
    retryWithin: 5_000,
    failLogouts: (context: BrowserContext, when: () => boolean) =>
      errorReply(context, isLogout, {
        status: 503,
        body: {statusCode: 503, message: 'Unavailable'},
        when,
      }),
  },
] as const) {
  test(`a restored page finishes a logout the browser could not save, sent while Wisp was ${failure}, in every tab`, async ({
    context,
    page,
    freshAccount: firstAccount,
  }) => {
    test.skip(
      test.info().project.name !== 'chrome',
      'Only a page the browser restores still holds a logout kept in memory.',
    );
    test.setTimeout(30_000);
    await recordRestores(context);
    let reachable = false;
    let logouts = 0;
    await loseConnection(context, isApi('/health'), {when: () => !reachable});
    await failLogouts(context, () => !reachable);
    context.on('request', (request) => {
      if (reachable && request.method() === 'POST' && isLogout(new URL(request.url()))) logouts++;
    });
    await openLogin(page, firstAccount);
    await refuseToSaveLogout(page);
    await settingsDialog(page).logOutButton.click();
    await expect(page).toHaveURL(LOGIN_PAGE);
    await leaveWisp(page);
    const secondAccount = await signInAsAnother(page);
    const otherTab = await context.newPage();
    await openLogin(otherTab, secondAccount);

    reachable = true;
    await page.goBack({waitUntil: 'commit'});
    await expect.poll(() => logouts, {timeout: retryWithin}).toBe(1);
    await expect(otherTab).toHaveURL(LOGIN_PAGE);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY)).toBe(
      JSON.stringify(['visible']),
    );
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect(page.getByText(firstAccount.email)).toHaveCount(0);
  });
}

test('a restored page signs out at once and sends its unfinished logout again, while an earlier try is unanswered, and leaving again changes nothing', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  test.skip(
    test.info().project.name !== 'chrome',
    'Only a page the browser restores still holds a logout kept in memory.',
  );
  await recordRestores(context);
  const releaseTry = await holdRequests(context, isLogout);
  try {
    await openLogin(page, firstAccount);
    await refuseToSaveLogout(page);
    await settingsDialog(page).logOutButton.click();
    await expect.poll(() => releaseTry.held.length).toBe(1);
    await leaveWisp(page);

    await page.goBack({waitUntil: 'commit'});
    await expect.poll(() => releaseTry.held.length).toBe(2);
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect(page.getByText(firstAccount.email)).toHaveCount(0);
    await expect.poll(() => readSavedData(page)).toBeNull();
    expect(await serverSessionStatus(page)).toBe(200);

    const otherTab = await context.newPage();
    await openLogin(otherTab, firstAccount);
    await expect
      .poll(async () => JSON.stringify(await readSavedData(page)))
      .toContain(firstAccount.email);
    await otherTab.close();
    await leaveWisp(page);
  } finally {
    releaseTry();
  }
  await releaseTry.held[1].response();
  await page.goBack({waitUntil: 'commit'});
  await expect(page).toHaveURL(LOGIN_PAGE);
  expect(await serverSessionStatus(page)).toBe(401);
  await expect.poll(() => readSavedData(page)).toBeNull();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY)).toBe(
    JSON.stringify(['visible', 'visible']),
  );
  await nextFrames(page);
  await expect(page.getByText("Couldn't finish logging out")).toHaveCount(0);
});

test('a logout confirmed while Wisp was left leaves another tab, where someone else logged in since, as it was', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  test.skip(
    test.info().project.name !== 'chrome',
    'Only a page the browser restores still holds a logout kept in memory.',
  );
  await recordRestores(context);
  const releaseAnswer = await holdRequests(context, isLogout, {times: 1, serverFirst: true});
  try {
    await openLogin(page, firstAccount);
    await refuseToSaveLogout(page);
    await settingsDialog(page).logOutButton.click();
    await expect.poll(() => releaseAnswer.held.length).toBe(1);
    await leaveWisp(page);
  } finally {
    releaseAnswer();
  }
  await releaseAnswer.held[0].response();
  const {otherTab, email} = await logInOnAnotherTab(context, page);

  await page.goBack({waitUntil: 'commit'});
  await expect(page).not.toHaveURL(loginPath);
  await nextFrames(otherTab);
  await expect(otherTab).toHaveURL(loginPath);
  await expect(loginSettings(otherTab).email).toContainText(email);
  await expect(page).toHaveURL('/');
  expect(await page.evaluate((key) => sessionStorage.getItem(key), RESTORES_KEY)).toBe(
    JSON.stringify(['visible']),
  );
  expect(await serverSessionStatus(otherTab)).toBe(200);
});

test('a logout sent again on Back takes every tab to login, also one where someone else logged in since or that was reloaded before the answer', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  test.skip(
    test.info().project.name !== 'chrome',
    'Only a page the browser restores still holds a logout kept in memory.',
  );
  const releaseAnswer = await holdRequests(context, isLogout, {times: 1, serverFirst: true});
  let releaseNewTry = () => {};
  let releaseOtherReads = () => {};
  try {
    await openLogin(page, firstAccount);
    await refuseToSaveLogout(page);
    await settingsDialog(page).logOutButton.click();
    await expect.poll(() => releaseAnswer.held.length).toBe(1);
    await leaveWisp(page);
    const {otherTab, email} = await logInOnAnotherTab(context, page);
    const newTry = await holdRequests(context, isLogout);
    releaseNewTry = newTry;

    await page.goBack({waitUntil: 'commit'});
    await expect.poll(() => newTry.held.length).toBe(1);
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect(otherTab).toHaveURL(LOGIN_PAGE);

    releaseOtherReads = await holdRequests(
      otherTab,
      (url) => url.origin === API_URL && url.pathname !== '/accounts/me',
    );
    await otherTab.goto(loginPath);
    await expect(loginSettings(otherTab).email).toContainText(email);
    await expect.poll(async () => JSON.stringify(await readSavedData(otherTab))).toContain(email);
    newTry();
    await expect(otherTab).toHaveURL(LOGIN_PAGE);
    await expect.poll(() => readSavedData(otherTab)).toBeNull();
    expect(await serverSessionStatus(otherTab)).toBe(401);
  } finally {
    releaseOtherReads();
    releaseNewTry();
    releaseAnswer();
  }
});

test('a logout on its way when Wisp is left ends the session without Wisp being opened again', async ({
  context,
  page,
  freshAccount: firstAccount,
}) => {
  test.skip(
    test.info().project.name !== 'chrome',
    'Only a page the browser keeps for Back can finish what it sent.',
  );
  await page.addInitScript(() =>
    window.addEventListener('pagehide', () => localStorage.setItem('e2e:left', 'yes')),
  );
  const release = await holdRequests(context, isLogout);
  try {
    await openLogin(page, firstAccount);
    await refuseToSaveLogout(page);
    await settingsDialog(page).logOutButton.click();
    await expect.poll(() => release.held.length).toBe(1);
    await leaveWisp(page);
    await expect
      .poll(async () => (await context.storageState()).origins.flatMap((o) => o.localStorage))
      .toContainEqual({name: 'e2e:left', value: 'yes'});
  } finally {
    release();
  }
  await expect.poll(() => serverSessionStatus(page)).toBe(401);
});
