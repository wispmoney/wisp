import {type Locator, type Page, expect} from '@playwright/test';

import {createAccount} from '../data/account.data';
import {REFRESH_RESULT} from '../data/bank-connection.data';
import {API_URL} from '../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  FILE_IMPORT_OFF,
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
  mockEmptyHome,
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

export const attentionLines = (scope: Page | Locator) => scope.getByTestId('bank-problem');

export async function openAccount(page: Page, accountId: string) {
  await accountRow(page, accountId).click();
  await expect(page).toHaveURL(new RegExp(`/accounts\\?(?:.+&)?accountId=${accountId}$`));
  const panel = page.getByTestId('account-panel');
  await expect(panel).toBeVisible();
  return panel;
}

export const panelRow = (panel: Locator, label: string) =>
  panel
    .locator('dl > div')
    .filter({has: panel.page().locator('dt', {hasText: new RegExp(`^${label}`)})});

export async function openRemoval(page: Page, accountId: string) {
  const panel = await openAccount(page, accountId);
  await panel.getByRole('button', {name: /^Remove /}).click();
  const dialog = page.getByRole('dialog').filter({has: page.getByTestId(/^remove-bank-confirm-/)});
  await expect(dialog.getByTestId(/^remove-bank-confirm-/)).toBeVisible();
  return dialog;
}

export async function chooseDeleteEverything(dialog: Locator) {
  await dialog.getByText('Delete everything', {exact: true}).click();
  await expect(dialog.getByRole('radio', {name: /^Delete everything/})).toBeChecked();
}

export async function routeMockedBankApp(page: Page, baseURL: string | undefined) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === API_URL && url.pathname === '/accounts/me') {
      return fulfillJson(route, createAccount({name: 'Example User'}));
    }
    if (url.origin === API_URL && url.pathname === '/bank-connections/aspsps')
      return fulfillJson(route, []);
    if (url.origin === API_URL && url.pathname === '/bank-connections/join-candidates')
      return fulfillJson(route, []);
    if (url.origin === API_URL && url.pathname === '/bank-transactions/balance-trend')
      return fulfillJson(route, {baseCurrency: 'EUR', interval: 'month', periods: []});
    if (url.origin === API_URL && url.pathname === '/bank-connections/coverage')
      return fulfillJson(route, {
        from: url.searchParams.get('asOf'),
        to: url.searchParams.get('asOf'),
        lastCoveredDay: null,
        accounts: [],
      });
    if (url.origin === API_URL && url.pathname === '/health') return fulfillJson(route, {});
    if (url.origin === API_URL && url.pathname === '/bank-imports')
      return fulfillJson(route, FILE_IMPORT_OFF, 404);
    if (url.origin === API_URL && url.pathname === '/reporting-currency')
      return fulfillJson(route, SETTLED_REPORTING_CURRENCY);
    if (url.origin === API_URL && url.pathname === '/bank-transactions/review-counts')
      return fulfillJson(route, EMPTY_REVIEW_COUNTS);
    if (url.origin === API_URL && url.pathname.endsWith('/refresh'))
      return fulfillJson(route, REFRESH_RESULT);
    if (url.origin === API_URL && url.pathname === '/notifications')
      return fulfillJson(route, {
        publicKey: null,
        preferences: {bankConnections: true},
      });
    if (url.origin === API_URL && url.pathname === '/support-banner')
      return fulfillJson(route, {text: null});
    if (url.origin === API_URL && url.pathname === '/error-tracking')
      return fulfillJson(route, {dsn: null});
    if (url.origin === API_URL && url.pathname === '/web-vitals')
      return route.fulfill({status: 204});
    if (url.origin === API_URL && url.pathname === '/data-exports/latest')
      return fulfillJson(route, {export: null});
    if (url.origin === API_URL && url.pathname === '/import-reminders')
      return fulfillJson(route, {reminders: []});
    if (url.origin === API_URL && url.pathname === '/auth/sessions') return fulfillJson(route, []);
    await route.abort('blockedbyclient');
    throw new Error(`Unmocked request: ${route.request().method()} ${url}`);
  });
  await mockEmptyHome(page);
}
