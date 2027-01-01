import type {Locator} from '@playwright/test';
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
import {expectSaidOnce} from '../../utils/access-pages';
import {errorReply} from '../../utils/api-mocks';
import {
  deleteDemo,
  demoLine,
  endedPage,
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
import {SAVED_DATA_KEY, offlineStatus, outdatedStatus, readSavedData} from '../../utils/saved-data';
import {sent} from '../../utils/sent-requests';

test.setTimeout(30_000);

const SOURCE = 'ref=example-newsletter&referrer=news.example.com';
const NEEDS_ACCOUNT = DEMO_ERROR_MESSAGES.needs_real_account;

const START_FAILED = "Couldn't start the demo. Try again.";
const DELETE_FAILED = "Couldn't delete your Wisp account. Try again.";
const DEMO = `${API_URL}/demo`;
const ACCOUNT = `${API_URL}/accounts/me`;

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
  await expect(demoLine(page)).toBeVisible();

  const tab = await page.context().newPage();
  await tab.goto('/transactions');
  await expect(transactionRow(tab, 'QR Payment 8841').line).toContainText('Gifts and donations');
  await expect(demoLine(tab)).toBeVisible();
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
  await expect(demoLine(page)).toBeVisible();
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
  await expect(demoLine(page)).toHaveCount(0);
  expect(starts).toEqual([]);

  await pressTryTheDemo(page);
  await page.getByRole('button', {name: 'Log out and try the demo'}).click();
  await expect(demoLine(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(starts).toHaveLength(1);

  await page.goto('/login');
  await loginForm(page).email.fill(freshAccount.email);
  await loginForm(page).password.fill(freshAccount.password);
  await page.getByRole('button', {name: 'Log in', exact: true}).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(demoLine(page)).toHaveCount(0);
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
  await expect.poll(async () => !!(await readSavedData(page))).toBe(true);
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
  await expect(demoLine(page)).toBeVisible();

  await otherTab.goto('/');
  await expect(signUpFree(otherTab).first()).toHaveAttribute('href', `/signup?${SOURCE}`);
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
  const {root, importStatements, heading} = addDataPage(page);
  await importStatements.click();
  await root.getByRole('option', {name: 'ING', exact: true}).click();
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
  await expect(demoLine(page)).toHaveCount(0);
});

test('a demo that is gone leads to a page that says so and offers a new demo and sign-up', async ({
  page,
}) => {
  await startDemo(page, `/demo?${SOURCE}`);
  await page.goto('/settings/login');
  await expect(demoLine(page)).toBeVisible();
  await expect.poll(async () => !!(await readSavedData(page))).toBe(true);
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
  await expect(demoLine(page)).toBeVisible();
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
  await page.context().setOffline(true);
  await expect(offlineStatus(page)).toBeVisible();
  await expect(demoLine(page)).toBeVisible();
  await expect(signUpFree(page).first()).toBeVisible();
  await page.context().setOffline(false);
  await expect(offlineStatus(page)).toHaveCount(0);

  await errorReply(page, /\/bank-(transactions|connections)/, {status: 503});
  await page.getByRole('link', {name: 'Transactions', exact: true}).first().click();
  await page.goBack();
  await expect(outdatedStatus(page)).toBeVisible({timeout: 15_000});
  await expect(demoLine(page)).toBeVisible();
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
  await expect(demoLine(page)).toBeVisible();

  await page.goto('/settings/login');
  const changeEmail = page.getByRole('button', {name: /^Change email/});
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
