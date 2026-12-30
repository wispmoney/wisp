import type {BrowserContext, Page, Route} from '@playwright/test';
import type {Account} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  accountsPage,
  addDataPage,
  createVerifiedAccount,
  expect,
  home,
  logIn,
  loginForm,
  loginSettings,
  monthStart,
  preferencesSettings,
  settingsDialog,
  sidebar,
  signupForm,
  statementImport,
  test,
} from '../../fixtures';
import {fulfillError, fulfillJson, holdRequests, loseConnection} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {
  SAVED_DATA_KEY,
  flushPersistence,
  logOutOnServer,
  offlineStatus,
  readSavedData,
  readTabStorage,
  refocus,
  serverSessionStatus,
  unreachableHeading,
  waitForOfflineShell,
} from '../../utils/saved-data';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const PAST_OFFLINE_LIMIT = '25:00:00';

async function openWithWaitingMessage(page: Page) {
  await page.clock.install();
  const lastOfHome = page.waitForResponse(`${API_URL}/import-reminders`);
  await page.goto('/verify-email');
  await expect(sidebar(page).navigation).toBeVisible();
  await (await lastOfHome).finished();
  const message = toasts(page).filter({hasText: 'Your email is already confirmed.'});
  await expect(message).toBeVisible();
  await setToastsPaused(page, true);
  return message;
}

const logoutLocks = (page: Page) =>
  page.evaluate(async () => {
    const {held = [], pending = []} = await navigator.locks.query();
    const count = (locks: LockInfo[]) => locks.filter(({name}) => name === 'wisp-logout').length;
    return {held: count(held), pending: count(pending)};
  });

async function expectSignedInAs(page: Page, account: {email: string}) {
  await loginSettings(page).open();
  await expect(loginSettings(page).email).toContainText(account.email);
}

async function holdAccountSaves(page: Page, answer: (route: Route) => Promise<void>) {
  const release = await holdRequests(page, '**/accounts/me', {method: 'PATCH', then: answer});
  return {
    release,
    held: () => release.held.length > 0,
    answered: () => release.held[0].response(),
  };
}

test('logging out while Wisp is unreachable clears saved data', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await settingsDialog(page).logOut();
  await expect.poll(() => readSavedData(page)).toBe(null);
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page.getByText("Couldn't finish logging out")).toBeVisible();
  await expect(page).toHaveURL(LOGIN_PAGE);
  expect(errors).toEqual([]);
  await page.reload();
  await expect(unreachableHeading(page)).toBeVisible();
});

test('asks for a secure connection where the browser has no Web Locks', async ({
  page,
  freshAccount,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  // Chrome: withholds Web Locks on plain HTTP origins other than localhost.
  await page.addInitScript(() => {
    delete (Navigator.prototype as {locks?: unknown}).locks;
  });
  await page.goto('about:blank');
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(API_URL)) apiRequests.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Wisp needs a secure connection'})).toBeVisible();
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page.getByText(freshAccount.email)).toBeHidden();
  expect(apiRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('a failed login in another tab leaves a signed-in tab as it is, and another person logging in there signs it out', async ({
  page,
  context,
  request,
  freshAccount,
}) => {
  const next = await createVerifiedAccount(request);
  await context.clock.install();
  await context.clearCookies();
  const other = await context.newPage();
  const otherLogin = loginForm(other);
  await other.goto('/login');
  await expect(otherLogin.submit).toBeVisible();
  await loginForm(page).logIn(freshAccount.email, freshAccount.password);
  await expectSignedInAs(page, freshAccount);
  await expect.poll(() => readSavedData(page)).not.toBe(null);

  await otherLogin.email.fill('nobody@example.com');
  await otherLogin.password.fill('not-the-password');
  await otherLogin.submit.click();
  await expect(other.getByText('The email or password is wrong.')).toBeVisible();
  await flushPersistence(other);
  expect(await readSavedData(page)).not.toBe(null);
  await expect(loginSettings(page).email).toContainText(freshAccount.email);

  await otherLogin.email.fill(next.email);
  await otherLogin.password.fill(next.password);
  await otherLogin.submit.click();
  await loginSettings(other).open();
  await expect(loginSettings(other).email).toContainText(next.email);
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page.getByText(freshAccount.email)).toBeHidden();
});

test('a logout that could not reach Wisp is completed once it is reachable again', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  test.setTimeout(30000);
  await page.goto('/transactions');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await settingsDialog(page).logOut();
  await expect.poll(() => readSavedData(page)).toBe(null);

  await context.setOffline(false);
  await expect.poll(() => serverSessionStatus(page), {timeout: 20_000}).toBe(401);
  await expect(sidebar(page).navigation).toBeHidden();
  expect(await readSavedData(page)).toBe(null);
  await page.reload();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(sidebar(page).navigation).toBeHidden();
});

test('logout clears private data even when its pending marker cannot be stored', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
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
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await settingsDialog(page).logOut();
  await expect.poll(() => readSavedData(page)).toBe(null);
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(toasts(page)).toContainText("Couldn't finish logging out");
  await toasts(page).getByRole('button', {name: 'Close'}).click();
  await expect(toasts(page)).toContainText("Keep Wisp open until you're logged out");
  await context.setOffline(false);
  await expect.poll(() => serverSessionStatus(page), {timeout: 20_000}).toBe(401);
});

test('another person logging in from another tab takes away the messages of the one before', async ({
  page,
  context,
  request,
}) => {
  const first = await createVerifiedAccount(request);
  const next = await createVerifiedAccount(request);
  const other = await context.newPage();
  await other.goto('/login');
  await expect(loginForm(other).heading).toBeVisible();
  await logIn(page.request, first);
  await openWithWaitingMessage(page);
  await loginForm(other).submitWith(next.email, next.password);
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(toasts(page)).toBeHidden();
});

test('when a check finds another account signed in, messages of the one before go and saving that fails is told again', async ({
  page,
  freshAccount: _account,
  request,
}) => {
  await page.addInitScript((key) => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (
      this: Storage,
      name: string,
      value: string,
    ) => void;
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name === key) throw new DOMException('Full', 'QuotaExceededError');
      setItem.call(this, name, value);
    };
  }, SAVED_DATA_KEY);
  const message = await openWithWaitingMessage(page);
  const next = await createVerifiedAccount(request);
  await logIn(page.request, next);
  await skipClock(page, PAST_OFFLINE_LIMIT);
  await expect(message).toBeHidden();
  await expect(toasts(page)).toContainText("Can't save data for offline use");
  await expect(sidebar(page).navigation).toBeVisible();
});

test('when a check finds another account signed in, Home shows only what that person has', async ({
  page,
  freshAccount: _account,
  request,
}) => {
  const statementOf = (info: string) =>
    statementFile(
      'statement.xml',
      camt053({entries: [{amount: '-12.50', day: '2026-03-02', info}]}),
    );
  const next = await createVerifiedAccount(request);
  await logIn(request, next);
  await importStatements(request, [statementOf('Example Bakery')]);

  await page.clock.install();
  await page.goto('/add-data?step=file&bank=abn-amro');
  const files = statementImport(page);
  await files.fileInput.setInputFiles([statementOf('Example Shop')]);
  await files.confirm();
  await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
  await files.done.click();
  const main = page.getByRole('main');
  const firstImport = main.getByRole('paragraph').filter({hasText: /^1\stransaction/});
  await expect(firstImport).toBeVisible();
  await expect(main.getByText('Example Shop').first()).toBeVisible();

  await logIn(page.request, next);
  await skipClock(page, PAST_OFFLINE_LIMIT);
  await expect(main.getByText('Example Bakery').first()).toBeVisible();
  await expect(main.getByText('Example Shop')).toHaveCount(0);
  await expect(firstImport).toHaveCount(0);
});

test('when a check finds another account signed in, the tab starts afresh on Home and keeps no page of the one before', async ({
  page,
  freshAccount: _account,
  request,
}) => {
  const next = await createVerifiedAccount(request);
  await page.goto('/transactions?search=coffee');
  await loginSettings(page).open();
  await logIn(page.request, next);
  await refocus(page);
  await home(page).arrived();
  await expect(page).toHaveURL('/');
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('coffee');
  await expectSignedInAs(page, next);
  await logOutOnServer(page);
  await refocus(page);
  await expect(page).toHaveURL(LOGIN_PAGE);
  expect(await readTabStorage(page)).not.toContain('coffee');
});

test('when saved data passes its limit offline, messages go with it', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  const message = await openWithWaitingMessage(page);
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await expect(message).toBeVisible();
  await skipClock(page, PAST_OFFLINE_LIMIT);
  await expect.poll(() => readSavedData(page)).toBe(null);
  await expect(message).toBeHidden();
});

test('two reconnecting tabs finish a pending logout only once', async ({
  page,
  context,
  freshAccount,
}) => {
  test.setTimeout(30000);
  await page.goto('/');
  await expectSignedInAs(page, freshAccount);
  const other = await context.newPage();
  await other.goto('/');
  await expectSignedInAs(other, freshAccount);
  await waitForOfflineShell(page);
  await waitForOfflineShell(other);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await settingsDialog(page).logOut();
  await expect.poll(() => readSavedData(page)).toBe(null);
  const release = await holdRequests(context, '**/auth/logout', {serverFirst: true});
  try {
    await context.setOffline(false);
    await expect.poll(() => logoutLocks(page)).toEqual({held: 1, pending: 1});
    await expect.poll(() => release.held).toHaveLength(1);
  } finally {
    release();
  }
  await expect.poll(() => logoutLocks(page)).toEqual({held: 0, pending: 0});
  expect(release.held).toHaveLength(1);
  for (const tab of [page, other])
    expect(await tab.evaluate(() => localStorage.getItem('wisp-pending-logout'))).toBe(null);
  expect(await serverSessionStatus(page)).toBe(401);
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(sidebar(other).navigation).toBeHidden();
});

test('an account save finishing after logout in another tab does not restore saved data', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  await context.clock.install();
  await page.goto('/settings/preferences');
  await monthStart(page).row.click();
  await expect(monthStart(page).day('1st')).toBeChecked();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  const save = await holdAccountSaves(page, async (route) => {
    const current = (await (await route.fetch({method: 'GET'})).json()) as Account;
    await fulfillJson<Account>(route, {...current, monthStartDay: 10});
  });
  try {
    await monthStart(page).day('10th').click();
    await monthStart(page).save.click();
    await expect.poll(save.held).toBe(true);

    const other = await context.newPage();
    await other.goto('/');
    await settingsDialog(other).logOut();
    await expect(other).toHaveURL(LOGIN_PAGE);
    await expect.poll(() => readSavedData(page)).toBe(null);
    await expect(preferencesSettings(page).timeZone).toBeHidden();
    await expect(page.locator('[data-layer]')).toHaveCount(0);
  } finally {
    save.release();
  }
  await save.answered();
  await flushPersistence(page);
  expect(await readSavedData(page)).toBe(null);
  await expect(preferencesSettings(page).timeZone).toBeHidden();
});

test('a save finishing after logout and a new login does not sign out the new account', async ({
  page,
  request,
  freshAccount: _account,
}) => {
  const next = await createVerifiedAccount(request);
  await page.goto('/settings/preferences');
  await monthStart(page).row.click();
  await expect(monthStart(page).day('1st')).toBeChecked();
  const save = await holdAccountSaves(page, (route) => fulfillError(route, 401, 'Unauthorized'));
  try {
    await monthStart(page).day('10th').click();
    await monthStart(page).save.click();
    await expect.poll(save.held).toBe(true);
    await page.keyboard.press('Escape');
    await expect(monthStart(page).sheet).toBeHidden();
    await settingsDialog(page).logOut();
    await loginForm(page).email.fill(next.email);
    await loginForm(page).password.fill(next.password);
    await loginForm(page).submit.click();
    await loginSettings(page).open();
    await expect(loginSettings(page).email).toContainText(next.email);
    await expect.poll(() => readSavedData(page)).not.toBe(null);
  } finally {
    save.release();
  }
  await expect(toasts(page)).toContainText("Couldn't save when your months start.");
  expect(await readSavedData(page)).not.toBe(null);
  await expect(page).not.toHaveURL(LOGIN_PAGE);
  await expect(loginSettings(page).email).toContainText(next.email);
  expect(await serverSessionStatus(page)).toBe(200);
});

test('logout clears saved data and the searches a tab keeps for Back, in other open tabs too', async ({
  page,
  context,
  freshAccount,
}) => {
  await page.goto('/transactions?search=coffee');
  await expectSignedInAs(page, freshAccount);
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  const other = await context.newPage();
  await other.goto('/transactions?search=coffee');
  await expectSignedInAs(other, freshAccount);
  await other.goBack();
  await expect(other).toHaveURL('/transactions?search=coffee');
  for (const tab of [page, other]) expect(await readTabStorage(tab)).toContain('coffee');
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(sidebar(other).navigation).toBeHidden();
  await expect.poll(() => readSavedData(other)).toBe(null);
  await expect(other).toHaveURL(LOGIN_PAGE);
  for (const tab of [page, other]) expect(await readTabStorage(tab)).not.toContain('coffee');
});

test('a signed-out tab reloaded offline as the person who logged in elsewhere keeps no search of the one before', async ({
  page,
  context,
  request,
  freshAccount,
}) => {
  const next = await createVerifiedAccount(request);
  await page.goto('/transactions?search=coffee');
  await expectSignedInAs(page, freshAccount);
  await waitForOfflineShell(page);
  await logOutOnServer(page);
  await refocus(page);
  await expect(page).toHaveURL(LOGIN_PAGE);
  expect(await readTabStorage(page)).toContain('coffee');

  const other = await context.newPage();
  await loginForm(other).logIn(next.email, next.password);
  await expectSignedInAs(other, next);
  await expect.poll(async () => JSON.stringify(await readSavedData(other))).toContain(next.email);
  await context.setOffline(true);
  await page.reload();
  await expect(sidebar(page).navigation).toBeVisible();
  expect(await readTabStorage(page)).not.toContain('coffee');
});

test('a signed-out tab that finds a new session signs out again when that session ends, and says so', async ({
  page,
  context,
  freshAccount,
}) => {
  await context.clearCookies();
  await loginForm(page).logIn(freshAccount.email, freshAccount.password);
  await expectSignedInAs(page, freshAccount);
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(LOGIN_PAGE);

  const other = await context.newPage();
  await loginForm(other).logIn(freshAccount.email, freshAccount.password);
  await expectSignedInAs(other, freshAccount);
  const sessionFound = page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith('/accounts/me') && response.ok(),
  );
  await context.setOffline(true);
  await context.setOffline(false);
  await sessionFound;
  await page.getByRole('link', {name: 'Wisp home'}).click();
  await expectSignedInAs(page, freshAccount);

  await logOutOnServer(page);
  const release = await holdRequests(page, `${API_URL}/**`, {
    when: (request) => new URL(request.url()).pathname !== '/accounts/me',
  });
  try {
    await refocus(page);
    await expect(page).toHaveURL(LOGIN_PAGE);
    const ended = page.getByText('You were logged out', {exact: true});
    await expect(ended).toBeVisible();
    expect(await countAfterToasts(page, ended)).toBe(1);
  } finally {
    release();
  }
});

test('a logout in another tab leaves a signed-out tab where it is', async ({
  page,
  context,
  freshAccount,
}) => {
  await context.clearCookies();
  const other = await context.newPage();
  await other.goto('/signup');
  await signupForm(other).email.fill('person@example.com');
  await loginForm(page).logIn(freshAccount.email, freshAccount.password);
  await expectSignedInAs(page, freshAccount);
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  await other.evaluate((key) => {
    window.addEventListener('storage', (event) => {
      if (event.key === key && event.newValue === null) document.body.dataset.cacheRemoved = '';
    });
  }, SAVED_DATA_KEY);
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(other.locator('body[data-cache-removed]')).toBeAttached();
  await expect(other).toHaveURL(/\/signup$/);
  await expect(signupForm(other).email).toHaveValue('person@example.com');
});

test('a session check answered after a logout in another tab does not sign that tab in', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  await context.clock.install();
  const other = await context.newPage();
  let checks = 0;
  other.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/accounts/me')) checks++;
  });
  const releaseCheck = await holdRequests(other, '**/accounts/me', {
    method: 'GET',
    times: 1,
    serverFirst: true,
  });
  try {
    void other.goto('/');
    await expect.poll(() => releaseCheck.held.length).toBe(1);
    const [heldCheck] = releaseCheck.held;

    await page.goto('/');
    await expect(sidebar(page).navigation).toBeVisible();
    await expect.poll(() => readSavedData(page)).not.toBe(null);
    await settingsDialog(page).logOut();
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect.poll(() => checks).toBe(2);
    await expect(other).toHaveURL(LOGIN_PAGE);

    const checkFinished = other.waitForEvent('requestfinished', (r) => r === heldCheck);
    releaseCheck();
    await checkFinished;
  } finally {
    releaseCheck();
  }
  await flushPersistence(other);
  await expect(other).toHaveURL(LOGIN_PAGE);
  await expect(sidebar(other).navigation).toBeHidden();
  expect(await readSavedData(other)).toBe(null);
});

test('does not queue an offline account change for replay after reconnect', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  test.setTimeout(20000);
  await page.goto('/settings/preferences');
  await expect(preferencesSettings(page).timeZone).toBeVisible();
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/accounts/me')) writes++;
  });
  await context.setOffline(true);
  // Base UI: a modal hides the header status from assistive tech.
  await expect(offlineStatus(page)).toBeVisible();
  await monthStart(page).row.click();
  await expect(monthStart(page).day('1st')).toBeChecked();
  await monthStart(page).day('10th').click();
  await expect(
    monthStart(page).sheet.getByRole('button', {name: /^Offline\s· Connect to save$/}),
  ).toBeDisabled();
  await page.keyboard.press('Enter');
  expect(writes).toBe(0);
  await page.keyboard.press('Escape');
  await expect(monthStart(page).sheet).toBeHidden();
  await context.setOffline(false);
  await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
  const account = await page.request.get(`${API_URL}/accounts/me`);
  expect(((await account.json()) as Account).monthStartDay).toBe(1);
  expect(writes).toBe(0);
});

test('a session check started before a real 401 cannot restore saved data', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  await context.clock.install();
  await page.goto('/transactions');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  await context.setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  const releaseAccount = await holdRequests(page, '**/accounts/me', {serverFirst: true});
  const releaseRefusals = await holdRequests(page, `${API_URL}/bank-transactions?**`, {
    then: (route) => fulfillError(route, 401, 'Unauthorized'),
  });
  try {
    await context.setOffline(false);
    await expect.poll(() => releaseAccount.held.length).toBeGreaterThan(0);
    releaseRefusals();
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect.poll(() => readSavedData(page)).toBe(null);
    const [heldCheck] = releaseAccount.held;
    const checkFinished = page.waitForEvent('requestfinished', (r) => r === heldCheck);
    releaseAccount();
    await checkFinished;
  } finally {
    releaseRefusals();
    releaseAccount();
  }
  await flushPersistence(page);
  expect(await readSavedData(page)).toBe(null);
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(loginForm(page).submit).toBeVisible();
});

test('confirms a saved session before routing on an online reload', async ({page, bankData}) => {
  await page.clock.install({time: HOME_NOW});
  await bankData(homeBankData());
  await page.goto('/');
  const figure = home(page).figure;
  await expect(figure).toContainText('€1,200');
  await expect
    .poll(async () =>
      (await readSavedData(page))?.clientState.queries.some(
        (query) => query.queryKey[1] === 'spending-pace',
      ),
    )
    .toBe(true);
  await bankData({
    accounts: [
      {transactions: [paid('2026-11-02', '-100.00', 'Example Energy', 'HOUSING_AND_UTILITIES')]},
    ],
  });
  const releaseReading = await holdRequests(page, '**/bank-transactions/spending-pace?**');
  try {
    await page.reload();
    await expect(figure).toContainText('€1,200');
    await expect.poll(() => releaseReading.held.length > 0).toBe(true);
  } finally {
    releaseReading();
  }
  await expect(figure).toContainText('€1,300');

  await page.goto('/settings/preferences');
  await expect(settingsDialog(page).root).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  expect((await logOutOnServer(page)).status()).toBe(204);

  const releaseCheck = await holdRequests(page, `${API_URL}/accounts/me`, {serverFirst: true});
  try {
    await page.reload();
    await expect.poll(() => releaseCheck.held.length > 0).toBe(true);
    await expect(
      settingsDialog(page).root.getByRole('radiogroup', {name: 'Theme', exact: true}),
    ).toHaveCount(0);
    await expect(sidebar(page).navigation).toBeHidden();
  } finally {
    releaseCheck();
  }
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect(loginForm(page).submit).toBeVisible();
  await expect.poll(() => readSavedData(page)).toBe(null);
});

const OUTAGES = [
  {
    name: 'browser offline',
    online: false,
    lose: (_page: Page, context: BrowserContext) => context.setOffline(true),
    restore: (_page: Page, context: BrowserContext) => context.setOffline(false),
  },
  {
    name: 'Wisp unreachable',
    online: true,
    lose: (page: Page) => loseConnection(page, `${API_URL}/**`),
    restore: async (page: Page) => {
      await page.unroute(`${API_URL}/**`);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    },
  },
];

for (const outage of OUTAGES) {
  test(`a saved session revoked while ${outage.name} redirects to login on reconnect`, async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    test.setTimeout(30000);
    await page.goto('/help');
    await expect(sidebar(page).navigation).toBeVisible();
    await waitForOfflineShell(page);
    await expect.poll(() => readSavedData(page)).not.toBe(null);

    await outage.lose(page, context);
    await page.reload();
    await expect(offlineStatus(page)).toBeVisible();
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    expect(await page.evaluate(() => navigator.onLine)).toBe(outage.online);
    expect((await logOutOnServer(page)).status()).toBe(204);

    const rejectedCheck = page.waitForResponse(
      (response) => response.url() === `${API_URL}/accounts/me` && response.status() === 401,
    );
    await outage.restore(page, context);
    await rejectedCheck;
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect(loginForm(page).submit).toBeVisible();
    await expect(sidebar(page).navigation).toBeHidden();
    await expect.poll(() => readSavedData(page)).toBe(null);
  });
}

test('a session revoked on the server clears saved data, signs out other tabs and is not reopened offline', async ({
  page,
  context,
  bankData,
}) => {
  await bankData({accounts: [{balance: '1234.56'}]});
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  const other = await context.newPage();
  await other.goto('/accounts');
  const otherTotal = accountsPage(other).total;
  await expect(otherTotal).toContainText('1,234.56');
  const revoked = await logOutOnServer(page);
  expect(revoked.status()).toBe(204);
  await page.reload();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await expect.poll(() => readSavedData(page)).toBe(null);
  await expect(other).toHaveURL(LOGIN_PAGE);
  await expect(otherTotal).toBeHidden();
  await expect(sidebar(other).navigation).toBeHidden();
  await other.close();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(sidebar(page).navigation).toBeHidden();
});
