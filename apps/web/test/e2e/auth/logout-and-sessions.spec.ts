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
  profileSettings,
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
  refocus,
  serverSessionStatus,
  unreachableHeading,
  waitForOfflineShell,
} from '../../utils/saved-data';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';

const PAST_OFFLINE_LIMIT = '25:00:00';

async function openWithWaitingMessage(page: Page) {
  await page.clock.install();
  const lastOfHome = page.waitForResponse(`${API_URL}/import-reminders`);
  await page.goto('/verify-email');
  await expect(sidebar(page).navigation).toBeVisible();
  await (await lastOfHome).finished();
  const message = toasts(page).filter({hasText: 'Your email has already been verified.'});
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
const nameSaveOutcome = (page: Page) =>
  page.getByText(/^(Name saved\.|Couldn't save your name\. Try again\.)$/);

async function expectSignedInAs(page: Page, account: {name: string}) {
  await sidebar(page).settings.click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(profileSettings(page).name).toContainText(account.name);
}

async function holdNameSaves(page: Page, answer: (route: Route) => Promise<void>) {
  const release = await holdRequests(page, '**/accounts/me', {method: 'PATCH', then: answer});
  return {release, held: () => release.held.length > 0};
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
  await expect(page.getByText("Couldn't confirm the logout")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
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
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(API_URL)) apiRequests.push(request.url());
  });
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Wisp needs a secure connection'})).toBeVisible();
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page.getByText(freshAccount.name)).toBeHidden();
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
  await expect(profileSettings(page).name).toContainText(freshAccount.name);

  await otherLogin.email.fill(next.email);
  await otherLogin.password.fill(next.password);
  await otherLogin.submit.click();
  await sidebar(other).settings.click();
  await expect(profileSettings(other).email).toContainText(next.email);
  await expect(page).toHaveURL(/\/login$/);
  await expect(sidebar(page).navigation).toBeHidden();
  await expect(page.getByText(freshAccount.name)).toBeHidden();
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
  await expect(page).toHaveURL(/\/login$/);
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
  await expect(page).toHaveURL(/\/login$/);
  await expect(toasts(page)).toContainText("Couldn't confirm the logout");
  await toasts(page).getByRole('button', {name: 'Close'}).click();
  await expect(toasts(page)).toContainText('Keep Wisp open until logout is confirmed');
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
  await expect(page).toHaveURL(/\/login$/);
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
  const firstImport = main.getByRole('paragraph').filter({hasText: /^1 transaction/});
  await expect(firstImport).toBeVisible();
  await expect(main.getByText('Example Shop').first()).toBeVisible();

  await logIn(page.request, next);
  await skipClock(page, PAST_OFFLINE_LIMIT);
  await expect(main.getByText('Example Bakery').first()).toBeVisible();
  await expect(main.getByText('Example Shop')).toHaveCount(0);
  await expect(firstImport).toHaveCount(0);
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
  freshAccount,
}) => {
  await context.clock.install();
  await page.goto('/settings/profile');
  await profileSettings(page).changeName.click();
  await expect(profileSettings(page).nameInput).toHaveValue(freshAccount.name);
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  const save = await holdNameSaves(page, async (route) => {
    const current = (await (await route.fetch({method: 'GET'})).json()) as Account;
    await fulfillJson<Account>(route, {...current, name: 'Late example'});
  });
  try {
    await profileSettings(page).nameInput.fill('Late example');
    await profileSettings(page).saveName.click();
    await expect.poll(save.held).toBe(true);

    const other = await context.newPage();
    await other.goto('/');
    await settingsDialog(other).logOut();
    await expect(other).toHaveURL(/\/login$/);
    await expect.poll(() => readSavedData(page)).toBe(null);
    await expect(profileSettings(page).name).toBeHidden();
    await expect(page.locator('[data-layer]')).toHaveCount(0);
  } finally {
    save.release();
  }
  await expect(nameSaveOutcome(page)).toBeVisible();
  await flushPersistence(page);
  expect(await readSavedData(page)).toBe(null);
  await expect(profileSettings(page).name).toBeHidden();
});

test('a save finishing after logout and a new login does not sign out the new account', async ({
  page,
  request,
  freshAccount,
}) => {
  const next = await createVerifiedAccount(request);
  await page.goto('/settings/profile');
  await profileSettings(page).changeName.click();
  await expect(profileSettings(page).nameInput).toHaveValue(freshAccount.name);
  const save = await holdNameSaves(page, (route) => fulfillError(route, 401, 'Unauthorized'));
  try {
    await profileSettings(page).nameInput.fill('Late example');
    await profileSettings(page).saveName.click();
    await expect.poll(save.held).toBe(true);
    await page.keyboard.press('Escape');
    await expect(profileSettings(page).nameForm).toBeHidden();
    await settingsDialog(page).logOut();
    await loginForm(page).email.fill(next.email);
    await loginForm(page).password.fill(next.password);
    await loginForm(page).submit.click();
    await sidebar(page).settings.click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(profileSettings(page).email).toContainText(next.email);
    await expect.poll(() => readSavedData(page)).not.toBe(null);
  } finally {
    save.release();
  }
  await expect(nameSaveOutcome(page)).toHaveText(/Couldn't save your name/);
  expect(await readSavedData(page)).not.toBe(null);
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(profileSettings(page).email).toContainText(next.email);
  expect(await serverSessionStatus(page)).toBe(200);
});

test('logout clears saved data in other open tabs too', async ({page, context, freshAccount}) => {
  await page.goto('/');
  await expectSignedInAs(page, freshAccount);
  await expect.poll(() => readSavedData(page)).not.toBe(null);
  const other = await context.newPage();
  await other.goto('/');
  await expectSignedInAs(other, freshAccount);
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(/\/login$/);
  await expect(sidebar(other).navigation).toBeHidden();
  await expect.poll(() => readSavedData(other)).toBe(null);
  await expect(other).toHaveURL(/\/login$/);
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
  await expect(page).toHaveURL(/\/login$/);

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
    await expect(page).toHaveURL(/\/login$/);
    const ended = page.getByText('Your session has expired', {exact: true});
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
  await expect(page).toHaveURL(/\/login$/);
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
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(() => checks).toBe(2);
    await expect(other).toHaveURL(/\/login$/);

    const checkFinished = other.waitForEvent('requestfinished', (r) => r === heldCheck);
    releaseCheck();
    await checkFinished;
  } finally {
    releaseCheck();
  }
  await flushPersistence(other);
  await expect(other).toHaveURL(/\/login$/);
  await expect(sidebar(other).navigation).toBeHidden();
  expect(await readSavedData(other)).toBe(null);
});

test('does not queue an offline account change for replay after reconnect', async ({
  page,
  context,
  freshAccount,
}) => {
  test.setTimeout(20000);
  await page.goto('/settings/profile');
  await expect(profileSettings(page).changeName).toBeVisible();
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/accounts/me')) writes++;
  });
  await context.setOffline(true);
  // Radix: a modal hides the header status from assistive tech.
  await expect(offlineStatus(page)).toBeVisible();
  await profileSettings(page).changeName.click();
  await expect(profileSettings(page).nameInput).toHaveValue(freshAccount.name);
  await profileSettings(page).nameInput.fill('Offline example');
  await expect(
    profileSettings(page).nameForm.getByRole('button', {name: /^Offline\s· Connect to save$/}),
  ).toBeDisabled();
  await page.keyboard.press('Enter');
  expect(writes).toBe(0);
  await page.keyboard.press('Escape');
  await expect(profileSettings(page).nameForm).toBeHidden();
  await context.setOffline(false);
  await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
  const account = await page.request.get(`${API_URL}/accounts/me`);
  expect(((await account.json()) as {name: string}).name).toBe(freshAccount.name);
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
    await expect(page).toHaveURL(/\/login$/);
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
  await expect(page).toHaveURL(/\/login$/);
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

  await page.goto('/settings/appearance');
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
  await expect(page).toHaveURL(/\/login$/);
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
    await expect(page).toHaveURL(/\/login$/);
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
  await expect(page).toHaveURL(/\/login$/);
  await expect.poll(() => readSavedData(page)).toBe(null);
  await expect(other).toHaveURL(/\/login$/);
  await expect(otherTotal).toBeHidden();
  await expect(sidebar(other).navigation).toBeHidden();
  await other.close();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(sidebar(page).navigation).toBeHidden();
});
