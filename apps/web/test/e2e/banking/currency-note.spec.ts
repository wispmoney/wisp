import type {Page} from '@playwright/test';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  home,
  settingsDialog,
  test,
} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {chooseDeleteEverything} from '../../utils/bank-connections';
import {nextFrames, reopenTab} from '../../utils/bank-refresh';
import {expectHomeOpensInPlace} from '../../utils/grey-rows';
import {expectLoaded, setTextSize} from '../../utils/layout';
import {
  CURRENCY_QUESTION,
  accountIn,
  connectIn,
  todayInAmsterdam,
} from '../../utils/reporting-currency';
import {countAfterToasts, toasts} from '../../utils/toasts';

const currencyNote = (page: Page) => page.getByRole('region', {name: 'Main currency'});

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

test('a second currency brings one line about totals on Home and Accounts, which leads to the main currency in Settings', async ({
  page,
  bankData,
}) => {
  await connectIn(bankData, 'Example Bank', 'EUR');
  await connectIn(bankData, 'Example Second Bank', 'GBP');
  const note = currencyNote(page);
  await page.goto('/accounts');
  await expect(note).toHaveText('Totals are in EUR. You can change this in Settings.');
  await expect(page.getByText(CURRENCY_QUESTION)).toHaveCount(0);
  await page.goto('/');
  await expect(note).toHaveText('Totals are in EUR. You can change this in Settings.');
  await note.getByRole('link', {name: 'Settings'}).click();
  await expect(settingsDialog(page).mainCurrency).toBeFocused();
  await expect(settingsDialog(page).mainCurrency).toBeInViewport();
});

test('closing the line about totals counts in every browser of the account until the main currency changes by itself', async ({
  page,
  browser,
  bankData,
}) => {
  const {connectionId} = await connectIn(bankData, 'Example Bank', 'EUR');
  await connectIn(bankData, 'Example Second Bank', 'GBP');
  await page.goto('/accounts');
  const saved = page.waitForResponse(`${API_URL}/reporting-currency/closed-note`);
  await currencyNote(page).getByRole('button', {name: 'Close'}).click();
  await expect(currencyNote(page)).toHaveCount(0);
  expect((await saved).status()).toBe(204);

  const other = await browser.newContext({
    storageState: {cookies: await page.context().cookies(), origins: []},
  });
  try {
    const otherPage = await other.newPage();
    await otherPage.goto('/');
    await home(otherPage).arrived();
    await expectLoaded(otherPage.getByRole('main'));
    await expect(currencyNote(otherPage)).toHaveCount(0);
    await otherPage.goto('/accounts');
    await expect(accountsPage(otherPage).account('Example GBP account')).toBeVisible();
    await expect(currencyNote(otherPage)).toHaveCount(0);

    const removed = await page.request.delete(`${API_URL}/bank-connections/${connectionId}`, {
      data: {confirmation: 'DELETE'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.status()).toBe(204);
    await connectIn(bankData, 'Example Third Bank', 'CHF');
    await otherPage.goto('/accounts');
    await expect(currencyNote(otherPage)).toHaveText(
      'Totals are in GBP. You can change this in Settings.',
    );
  } finally {
    await other.close();
  }
});

test('a line about totals whose closing fails stays closed without an error while Wisp is open, and is back at the next start', async ({
  page,
  bankData,
}) => {
  await connectIn(bankData, 'Example Bank', 'EUR');
  await connectIn(bankData, 'Example Second Bank', 'GBP');
  const closing = `${API_URL}/reporting-currency/closed-note`;
  await rateLimited(page, closing, {method: 'PUT'});
  const release = await holdRequests(page, closing, {method: 'PUT'});
  const note = currencyNote(page);
  try {
    await page.goto('/');
    const failed = page.waitForResponse(closing);
    await note.getByRole('button', {name: 'Close'}).click();
    await expect(note).toHaveCount(0);
    release();
    expect((await failed).status()).toBe(429);
  } finally {
    release();
  }
  const reread = page.waitForResponse(`${API_URL}/reporting-currency`);
  await reopenTab(page);
  await reread;
  await page.getByRole('link', {name: 'Accounts', exact: true}).click();
  await expect(accountsPage(page).account('Example GBP account')).toBeVisible();
  await expect(note).toHaveCount(0);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  await page.reload();
  await expect(note).toBeVisible();
});

test('a closing answered only after another currency was chosen changes neither that choice nor its closed line', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{name: 'Example EUR account', currency: 'EUR'}]});
  await bankData({accounts: [{name: 'Example GBP account', currency: 'GBP'}]});
  const closing = `${API_URL}/reporting-currency/closed-note`;
  const release = await holdRequests(page, closing, {method: 'PUT', serverFirst: true});
  const note = currencyNote(page);
  const {mainCurrency} = settingsDialog(page);
  try {
    await page.goto('/settings/preferences');
    await expect(mainCurrency).toContainText('EUR');
    await page.getByRole('link', {name: 'Accounts', exact: true}).click();
    await note.getByRole('button', {name: 'Close'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await page.goBack();
    await mainCurrency.click();
    await page
      .getByRole('dialog', {name: 'Main currency'})
      .getByRole('option', {name: 'GBP British Pound'})
      .click();
    await expect(mainCurrency).toContainText('GBP');
    const answered = page.waitForResponse(closing);
    release();
    await answered;
  } finally {
    release();
  }
  await nextFrames(page);
  await expect(mainCurrency).toContainText('GBP');
  const reread = await holdRequests(page, `${API_URL}/reporting-currency`, {method: 'GET'});
  try {
    await page.getByRole('link', {name: 'Accounts', exact: true}).click();
    await expect(accountsPage(page).account('Example GBP account')).toBeVisible();
    await expect(note).toHaveCount(0);
  } finally {
    reread();
  }
});

test('the line about totals goes once the bank in the other currency is removed, and Home keeps the columns its grey rows had', async ({
  page,
  bankData,
}) => {
  await setTextSize(page, '150%');
  await page.setViewportSize({width: 1000, height: 900});
  await connectIn(bankData, 'Example Second Bank', 'GBP');
  const [today, account] = [todayInAmsterdam(), accountIn('CHF')];
  await bankData({
    bankName: 'Example Bank',
    syncedAt: new Date().toISOString(),
    accounts: [
      {
        ...account,
        transactionsFetchedThrough: today,
        transactions: account.transactions.map((one) => ({...one, bookingDate: today})),
      },
    ],
  });
  await page.goto('/accounts');
  const note = currencyNote(page);
  await expect(note).toBeVisible();

  const accounts = accountsPage(page);
  await accounts.account('Example GBP account').click();
  await accounts.removeBank('Example Second Bank').click();
  const dialog = page.getByRole('alertdialog').filter({hasText: 'Delete everything'});
  await chooseDeleteEverything(dialog);
  await dialog.getByRole('button', {name: 'Delete everything', exact: true}).click();

  await expect(page).toHaveURL(/\/accounts$/);
  await expect(accounts.account('Example GBP account')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await expectHomeOpensInPlace(page);
});
