import type {Page} from '@playwright/test';
import {DEMO_ERROR_MESSAGES} from '@wisp/contracts';

import {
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
import {
  deleteDemo,
  demoLine,
  followLinkElsewhere,
  offer,
  pressTryTheDemo,
  startButton,
  startDemo,
} from '../../utils/demo';
import {EmailUtils} from '../../utils/email-utils';
import {readSavedData} from '../../utils/saved-data';
import {sent} from '../../utils/sent-requests';

test.setTimeout(30_000);

const SOURCE = 'ref=example-newsletter&referrer=news.example.com';
const NEEDS_ACCOUNT = DEMO_ERROR_MESSAGES.needs_real_account;

const signUpFree = (page: Page) =>
  page.getByRole('link', {name: 'Sign up free', exact: true}).filter({visible: true});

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

  await startButton(page).click();
  await expect(demoLine(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(starts).toHaveLength(1);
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
  await page.getByRole('link', {name: 'Stay logged in'}).click();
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
  await page.goto('/transactions');
  await expect(page.getByRole('heading', {name: 'Your demo has ended'})).toBeVisible();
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
  await dialog.getByRole('button', {name: 'Delete Wisp account'}).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/');
  await expect(loginForm(page).email).toBeVisible();
});
