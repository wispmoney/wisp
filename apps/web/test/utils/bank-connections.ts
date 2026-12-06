import {type Locator, type Page, expect} from '@playwright/test';

import {createAccount} from '../data/account.data';
import {REFRESH_RESULT} from '../data/bank-connection.data';
import {API_URL} from '../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  FILE_IMPORT_OFF,
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
} from './api-mocks';

export const BANK_CONNECTION_LINE =
  "Bank connection by Enable Banking Oy, an account information service provider registered with the Finnish Financial Supervisory Authority. Wisp can only read your accounts. It can't move money.";

export async function expectBankConnectionLine(scope: Locator) {
  await expect(scope).toContainText(BANK_CONNECTION_LINE);
  await expect(scope.getByRole('link', {name: 'Enable Banking Oy'})).toHaveAttribute(
    'href',
    /^https:\/\/euclid\.eba\.europa\.eu\/register\/pir\//,
  );
}

export const accountRow = (page: Page, accountId: string) =>
  page.getByTestId(`account-row-${accountId}`);

export const attentionLines = (scope: Page | Locator) =>
  scope.locator('[data-testid="account-freshness"][data-tone="warning"]');

export async function openAccount(page: Page, accountId: string) {
  await accountRow(page, accountId).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/accounts/${accountId}$`));
  const about = page.getByTestId('account-about');
  await expect(about).toBeVisible();
  return about;
}

export async function openRemoval(page: Page, accountId: string) {
  await openAccount(page, accountId);
  await page
    .getByTestId('account-settings')
    .getByRole('button', {name: /^Remove connection/})
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId(/^remove-bank-confirm-/)).toBeVisible();
  return dialog;
}

export async function chooseDeleteEverything(dialog: Locator) {
  await dialog.getByText('Delete everything', {exact: true}).click();
  await expect(dialog.getByRole('radio', {name: /^Delete everything/})).toBeChecked();
}

export async function routeMockedBankApp(page: Page, baseURL: string | undefined) {
  // Every non-app request is intercepted; an incomplete mock must never reach a real bank/API.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === API_URL && url.pathname === '/accounts/me') {
      return fulfillJson(route, createAccount({name: 'Example User'}));
    }
    if (url.origin === API_URL && url.pathname === '/bank-connections/aspsps')
      return fulfillJson(route, []);
    if (url.origin === API_URL && url.pathname === '/health') return fulfillJson(route, {});
    // Connections asks whether file import is on: off unless a spec routes it.
    if (url.origin === API_URL && url.pathname === '/bank-imports')
      return fulfillJson(route, FILE_IMPORT_OFF, 404);
    // Connections asks whether the owner still has to choose a currency for totals.
    if (url.origin === API_URL && url.pathname === '/reporting-currency')
      return fulfillJson(route, SETTLED_REPORTING_CURRENCY);
    // The navigation's review badge reads these on every page.
    if (url.origin === API_URL && url.pathname === '/bank-transactions/review-counts')
      return fulfillJson(route, EMPTY_REVIEW_COUNTS);
    if (url.origin === API_URL && url.pathname.endsWith('/refresh'))
      return fulfillJson(route, REFRESH_RESULT);
    // Settings reads whether this server sends notifications.
    if (url.origin === API_URL && url.pathname === '/notifications')
      return fulfillJson(route, {
        publicKey: null,
        preferences: {bankConnections: true},
      });
    // Settings and Help show the operator's support banner; none is set.
    if (url.origin === API_URL && url.pathname === '/support-banner')
      return fulfillJson(route, {text: null});
    // Every page load asks whether errors are reported; none are.
    if (url.origin === API_URL && url.pathname === '/error-tracking')
      return fulfillJson(route, {dsn: null});
    // A signed-in page sends its speed samples as it is hidden, as on a reload.
    if (url.origin === API_URL && url.pathname === '/web-vitals')
      return route.fulfill({status: 204});
    // Log out sits in Settings › Security, beside the session list.
    if (url.origin === API_URL && url.pathname === '/auth/sessions') return fulfillJson(route, []);
    await route.abort('blockedbyclient');
    throw new Error(`Unmocked request: ${route.request().method()} ${url}`);
  });
}
