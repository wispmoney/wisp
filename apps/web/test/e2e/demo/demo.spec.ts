import type {Locator, Page} from '@playwright/test';
import {DEMO_ERROR_MESSAGES} from '@wisp/contracts';

import {
  API_URL,
  addDataPage,
  expect,
  loginForm,
  loginSettings,
  signupForm,
  test,
  transactionDetails,
  transactionRow,
  verifyEmailForm,
} from '../../fixtures';
import {expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {errorReply, fulfillError, holdRequests, loseReplies} from '../../utils/api-mocks';
import {
  deleteDemo,
  demoStrip,
  followLinkElsewhere,
  offer,
  pressTryTheDemo,
  signUpFree,
  startButton,
  startDemo,
} from '../../utils/demo';
import {EmailUtils} from '../../utils/email-utils';
import {focusedOutlineFaults} from '../../utils/focus';
import {tabTo} from '../../utils/keyboard';
import {boxOf, layoutShifts} from '../../utils/layout';
import {
  SAVED_DATA_KEY,
  offlineStatus,
  outdatedStatus,
  readSavedData,
  serverSessionStatus,
  waitForSavedData,
} from '../../utils/saved-data';
import {sent} from '../../utils/sent-requests';
import {countAfterToasts, shownAndWaitingToasts} from '../../utils/toasts';

test.use({timezoneId: 'UTC'});
test.setTimeout(30_000);

const SOURCE = 'ref=example-newsletter&referrer=news.example.com';
const NEEDS_ACCOUNT = DEMO_ERROR_MESSAGES.needs_real_account;

const START_FAILED = "Couldn't start the demo. Try again.";
const DELETE_FAILED = "Couldn't delete your Wisp account. Try again.";
const DEMO = `${API_URL}/demo`;
const ACCOUNT = `${API_URL}/accounts/me`;

const endedPage = (page: Page) => page.getByRole('heading', {name: 'Your demo has ended'});

test('pressing the button on the site opens Home with made-up data, and a change stays after a refresh and in a new tab', async ({
  page,
}) => {
  await startDemo(page);
  await expect(page.getByRole('heading', {name: 'Latest transactions'})).toBeVisible();

  await page.goto('/transactions');
  await transactionRow(page, 'QR Payment 8841').open.click();
  const details = transactionDetails(page);
  await details.category.click();
  await details.option('Gifts and donations').click();
  await details.update.click();
  const changed = transactionRow(page, 'QR Payment 8841').line;
  await expect(changed).toContainText('Gifts and donations');
  await page.reload();
  await expect(changed).toContainText('Gifts and donations');
  await expect(demoStrip(page)).toBeVisible();

  const tab = await page.context().newPage();
  await tab.goto('/transactions');
  await expect(transactionRow(tab, 'QR Payment 8841').line).toContainText('Gifts and donations');
  await expect(demoStrip(tab)).toBeVisible();
});

test("a link to the demo's address starts nothing until the visitor presses the button there", async ({
  page,
}) => {
  const starts = sent(page, 'POST', /^\/demo$/);
  await followLinkElsewhere(page);
  await expect(offer(page)).toBeVisible();
  await expect(startButton(page)).toBeEnabled();
  await page.goto('/demo');
  await expect(startButton(page)).toBeEnabled();
  expect(starts).toEqual([]);

  await errorReply(page, DEMO, {status: 503, method: 'POST', times: 1});
  await startButton(page).click();
  await expectSaidOnce(page, page.getByText(START_FAILED));
  await startButton(page).click();
  await expect(demoStrip(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(starts).toHaveLength(2);
});

test('someone logged in is asked before the demo replaces their session, and staying changes nothing', async ({
  page,
  freshAccount,
}) => {
  const starts = sent(page, 'POST', /^\/demo$/);
  const question = page.getByRole('heading', {name: 'Leave your account for the demo?'});
  await pressTryTheDemo(page);
  await expect(question).toBeVisible();
  await expect(page.getByRole('main').getByText(freshAccount.email.toLowerCase())).toBeVisible();
  await page.getByRole('button', {name: 'Stay logged in'}).click();
  await expect(page).toHaveURL('/');
  await page.goto('/settings/login');
  await expect(loginSettings(page).email).toContainText(freshAccount.email.toLowerCase());
  await expect(demoStrip(page)).toHaveCount(0);
  expect(starts).toEqual([]);

  await pressTryTheDemo(page);
  await page.getByRole('button', {name: 'Log out and try the demo'}).click();
  await expect(demoStrip(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(starts).toHaveLength(1);

  await page.goto('/login');
  await loginForm(page).email.fill(freshAccount.email);
  await loginForm(page).password.fill(freshAccount.password);
  await page.getByRole('button', {name: 'Log in', exact: true}).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(demoStrip(page)).toHaveCount(0);
});

test('once the demo has replaced a session, the old account is gone from every tab, also while the demo cannot be read', async ({
  page,
  freshAccount,
}) => {
  const starts = sent(page, 'POST', /^\/demo$/);
  const otherTab = await page.context().newPage();
  await otherTab.goto('/settings/login');
  await expect(loginSettings(otherTab).email).toContainText(freshAccount.email.toLowerCase());

  await pressTryTheDemo(page, `/demo?${SOURCE}`);
  const leave = page.getByRole('button', {name: 'Log out and try the demo'});
  await expect(leave).toBeVisible();
  await waitForSavedData(page);
  await errorReply(page, ACCOUNT, {
    status: 503,
    method: 'GET',
    when: () => starts.length > 0,
    times: 2,
  });
  await leave.click();
  for (let tries = 0; tries < 2; tries++) {
    await expectSaidOnce(page, page.getByText(START_FAILED));
    await expect(page.getByText(freshAccount.email.toLowerCase())).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Stay logged in'})).toHaveCount(0);
    expect(JSON.stringify(await readSavedData(page))).not.toContain(
      freshAccount.email.toLowerCase(),
    );
    await expect(otherTab).toHaveURL(/\/login/);
    await startButton(page).click();
  }
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page)).toBeVisible();

  await otherTab.goto('/');
  await expect(signUpFree(otherTab).first()).toHaveAttribute('href', `/signup?${SOURCE}`);
});

test('a start whose answer is lost on the way opens the demo it made, and never shows the old account again', async ({
  page,
  freshAccount,
}) => {
  const email = freshAccount.email.toLowerCase();
  const leave = page.getByRole('button', {name: 'Log out and try the demo'});
  await pressTryTheDemo(page, `/demo?${SOURCE}`);
  await errorReply(page, DEMO, {status: 503, method: 'POST', times: 1});
  await leave.click();
  await expectSaidOnce(page, failureAtButton(page, START_FAILED));
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Stay logged in'})).toBeEnabled();

  const lost = await loseReplies(page, DEMO, {method: 'POST', midway: true, times: 1});
  await errorReply(page, ACCOUNT, {
    status: 503,
    method: 'GET',
    when: () => lost.length > 0,
    times: 1,
  });
  await leave.click();
  await expectSaidOnce(page, failureAtButton(page, START_FAILED));
  await expect(startButton(page)).toBeEnabled();
  await expect(page.getByText(email)).toHaveCount(0);
  expect(JSON.stringify(await readSavedData(page))).not.toContain(email);

  await page.reload();
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page).getByRole('link')).toHaveAttribute('href', `/signup?${SOURCE}`);

  await page.context().clearCookies();
  await pressTryTheDemo(page, `/demo?${SOURCE}`);
  await expect(demoStrip(page)).toBeVisible();
});

test('while nobody knows whether a start arrived, no tab shows or changes the old account, and a second press opens the demo it made', async ({
  page,
  freshAccount,
}) => {
  const email = freshAccount.email.toLowerCase();
  const otherTab = await page.context().newPage();
  await otherTab.goto('/settings/login');
  await expect(loginSettings(otherTab).email).toContainText(email);
  await pressTryTheDemo(page, `/demo?${SOURCE}`);
  const leave = page.getByRole('button', {name: 'Log out and try the demo'});
  await expect(leave).toBeVisible();

  const lost = await loseReplies(page, DEMO, {method: 'POST', midway: true, times: 1});
  const answerCheck = await holdRequests(page, ACCOUNT, {
    method: 'GET',
    when: () => lost.length > 0,
    times: 1,
    then: (route) => fulfillError(route, 503),
  });
  try {
    await leave.click();
    await expect.poll(() => answerCheck.held.length).toBe(1);
    await expect(otherTab).toHaveURL(/\/login/);
    await expect(page.getByText(email)).toHaveCount(0);
    expect(JSON.stringify(await readSavedData(page))).not.toContain(email);
  } finally {
    answerCheck();
  }
  await expectSaidOnce(page, failureAtButton(page, START_FAILED));
  await startButton(page).click();
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page).getByRole('link')).toHaveAttribute('href', `/signup?${SOURCE}`);
});

test('leaving the demo logs it out, forgets it in this browser and opens the site', async ({
  page,
}) => {
  await startDemo(page, `/demo?${SOURCE}`);
  const otherTab = await page.context().newPage();
  await otherTab.goto('/accounts');
  await expect(demoStrip(otherTab)).toBeVisible();

  const logout = `${API_URL}/auth/logout`;
  const leave = demoStrip(page).getByRole('button');
  await expect(leave).toHaveAccessibleName('Leave demo');
  await errorReply(page, logout, {status: 503, method: 'POST', times: 1});
  await leave.click();
  const failure = shownAndWaitingToasts(page);
  await expect(failure.getByText("Couldn't leave the demo. Try again.")).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(leave).toHaveAccessibleName('Try again');
  await expect(page).toHaveURL('/');
  expect(await serverSessionStatus(page)).toBe(200);

  await page.unroute(logout);
  await loseReplies(page, logout, {method: 'POST', times: 1});
  const release = await holdRequests(page, logout, {method: 'POST'});
  try {
    await leave.click();
    await expect(leave).toHaveAttribute('aria-busy', 'true');
  } finally {
    release();
  }
  await expect(page).toHaveURL(`${process.env.VITE_SITE_URL}/`);
  expect(await serverSessionStatus(page)).toBe(401);
  await expect(otherTab).toHaveURL('/login');

  await page.goto('/');
  await expect(loginForm(page).email).toBeVisible();
  await expect(loginForm(page).signUp).toHaveAttribute('href', '/signup');
});

test('a source tag that reads as a number reaches sign-up as it was written', async ({page}) => {
  for (const ref of ['123', 'true']) {
    await page.goto(`/accounts?ref=${ref}`);
    await expect(loginForm(page).signUp).toHaveAttribute('href', `/signup?ref=${ref}`);
    await startDemo(page, `/demo?ref=${ref}`);
    await expect(signUpFree(page).first()).toHaveAttribute('href', `/signup?ref=${ref}`);
    await demoStrip(page).getByRole('button', {name: 'Leave demo'}).click();
    await expect(page).toHaveURL(`${process.env.VITE_SITE_URL}/`);
  }
});

test('each place that needs a real account says so before anything is filled in', async ({
  page,
}) => {
  await startDemo(page);
  const refusals: string[] = [];
  page.on('response', (response) => {
    if (response.status() === 403) refusals.push(response.url());
  });

  for (const {form, name} of [
    {form: 'login?form=change-email', name: 'Change email'},
    {form: 'login?form=change-password', name: 'Change password'},
    {form: 'login?form=two-factor', name: 'Two-factor authentication'},
    {form: 'integrations?form=new-token', name: 'New access token'},
    {form: 'data?form=export-data', name: 'Export all data'},
  ]) {
    await page.goto(`/settings/${form}`);
    const dialog = page.getByRole('dialog', {name, exact: true});
    await expect(dialog).toContainText(NEEDS_ACCOUNT);
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    await expect(signUpFree(page).last()).toBeVisible();
  }

  for (const {path, control} of [
    {path: '/settings/preferences', control: 'Categorize with AI'},
    {path: '/settings/notifications', control: 'Everyday'},
  ]) {
    await page.goto(path);
    await expect(page.getByRole('switch', {name: control})).toBeDisabled();
    await expect(page.getByText(NEEDS_ACCOUNT)).toBeVisible();
  }

  await page.goto('/add-data');
  await addDataPage(page).connect.click();
  await expect(addDataPage(page).heading('This needs a real account')).toBeVisible();
  await expect(addDataPage(page).bankSearch).toHaveCount(0);
  expect(refusals).toEqual([]);
});

test("the import's last step leads to sign-up with the source the visitor came from, which makes a real account", async ({
  page,
}) => {
  const signUps = sent(page, 'POST', /^\/auth\/signup$/);
  await startDemo(page, `/demo?${SOURCE}`);
  await page.goto('/add-data');
  const {root, bankSearch, importStatements, heading} = addDataPage(page);
  await importStatements.click();
  await bankSearch.fill('ING');
  await root.getByRole('option', {name: /^ING( Netherlands)?$/}).click();
  await expect(heading('Get your file from ING')).toBeVisible();
  await expect(root.getByText('Sign up free and import your own file.')).toBeVisible();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await root.getByRole('link', {name: 'Sign up free'}).last().click();
  await expect(page).toHaveURL(`/signup?${SOURCE}`);

  const email = await signupForm(page).signUp();
  await verifyEmailForm(page).heading.waitFor();
  expect(signUps).toEqual([
    expect.objectContaining({ref: 'example-newsletter', referrer: 'news.example.com'}),
  ]);
  await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(email));
  await expect(addDataPage(page).setup).toBeVisible();
  await expect(demoStrip(page)).toHaveCount(0);
});

test('a demo that is gone leads to a page that says so and offers a new demo, sign-up, and the page asked for after logging in', async ({
  page,
  freshAccount,
}) => {
  await page.context().clearCookies();
  await startDemo(page, `/demo?${SOURCE}`);
  await page.goto('/settings/login');
  await expect(demoStrip(page)).toBeVisible();
  await waitForSavedData(page);
  await deleteDemo(page);
  const token = crypto.randomUUID();
  for (const [path, title] of [
    [`/reset-password?token=${token}&email=user@example.com`, 'Choose a new password'],
    ['/login', 'Log in to Wisp'],
    ['/signup', 'Create your account'],
  ]) {
    const link = await page.context().newPage();
    await link.goto(path);
    await expect(link.getByRole('heading', {name: title, level: 1})).toBeVisible();
    await expect(link).toHaveURL(path);
    await link.close();
  }
  await page.reload();
  await expect(endedPage(page)).toBeVisible();
  await expect(signUpFree(page)).toHaveAttribute('href', `/signup?${SOURCE}`);

  await page.evaluate((key) => localStorage.removeItem(key), SAVED_DATA_KEY);
  await page.goto('/transactions');
  await expect(endedPage(page)).toBeVisible();
  await expect(signUpFree(page)).toHaveAttribute('href', `/signup?${SOURCE}`);
  await page.getByRole('button', {name: 'Start a new demo'}).click();
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page)).toBeVisible();

  await deleteDemo(page);
  await page.goto('/transactions?search=rent');
  await expect(endedPage(page)).toBeVisible();
  await page.getByRole('link', {name: 'Log in', exact: true}).click();
  await loginForm(page).email.fill(freshAccount.email);
  await loginForm(page).password.fill(freshAccount.password);
  await page.getByRole('button', {name: 'Log in', exact: true}).click();
  await expect(page).toHaveURL(/\/transactions\?search=rent/);
});

test('a visitor deletes the demo without a password', async ({page}) => {
  await startDemo(page);
  await page.goto('/settings/data?form=delete-account');
  const dialog = page.getByRole('dialog', {name: 'Delete Wisp account'});
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  const confirm = dialog.getByRole('button', {name: /^(Delete Wisp account|Try again)$/});
  await errorReply(page, ACCOUNT, {status: 503, method: 'DELETE', times: 1});
  await confirm.click();
  await expectSaidOnce(page, page.getByText(DELETE_FAILED));
  await confirm.click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/');
  await expect(loginForm(page).email).toBeVisible();
});

test('the demo says so while its figures are older or Wisp is out of reach', async ({page}) => {
  await startDemo(page);
  await expect(page.getByRole('heading', {name: 'Latest transactions'})).toBeVisible();
  const leave = demoStrip(page).getByRole('button');
  const strip = await boxOf(demoStrip(page));
  await page.context().setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await expect(leave).toBeDisabled();
  await expect(leave).toHaveAccessibleName('Offline · Connect to leave');
  expect(layoutShifts(strip, await boxOf(demoStrip(page)))).toEqual([]);
  await expect(signUpFree(page).first()).toBeVisible();

  await errorReply(page, /\/bank-(transactions|connections)/, {status: 503});
  await page.context().setOffline(false);
  await expect(outdatedStatus(page)).toBeVisible({timeout: 15_000});
  await expect(leave).toBeEnabled();
  await expect(leave).toHaveAccessibleName('Leave demo');
  await expect(signUpFree(page).first()).toBeVisible();
});

test('a visitor starts the demo, meets a place that needs an account, goes to sign up and deletes the demo by keyboard', async ({
  page,
}) => {
  const {keyboard} = page;
  const press = async (control: Locator) => {
    await tabTo(control);
    expect(await focusedOutlineFaults(page)).toEqual([]);
    await keyboard.press('Enter');
  };
  await page.goto('/demo');
  await press(startButton(page));
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page)).toBeVisible();

  await page.goto('/settings/login');
  const changeEmail = loginSettings(page).email;
  await press(changeEmail);
  const sheet = page.getByRole('dialog', {name: 'Change email'});
  await expect(sheet).toContainText(NEEDS_ACCOUNT);
  await keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(changeEmail).toBeFocused();
  await press(changeEmail);
  await press(sheet.getByRole('link', {name: 'Sign up free'}));
  await expect(page).toHaveURL('/signup');

  await page.goto('/settings/data');
  await press(signUpFree(page).first());
  await expect(page).toHaveURL('/signup');

  await page.goto('/settings/data');
  await press(page.getByRole('button', {name: /^Delete Wisp account/}));
  await press(
    page
      .getByRole('dialog', {name: 'Delete Wisp account'})
      .getByRole('button', {name: 'Delete Wisp account'}),
  );
  await expect(loginForm(page).email).toBeVisible();
});
