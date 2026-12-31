import {type Locator, type Page, expect} from '@playwright/test';
import type {
  Account,
  AiAllowance,
  BankAccountJoinCandidate,
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  BankLogo,
  BankSyncRun,
  BankTransactionReviewCounts,
  ClosedTaskList,
  DataCoverage,
  ErrorResponse,
  ErrorTrackingConfig,
  ImportReminderList,
  LatestDataExportResponse,
  NotificationSettings,
  PendingEmailChange,
  ReportingCurrency,
  ScopedBankBalanceTrend,
  Session,
  SupportBanner,
  TestBankDataRequest,
} from '@wisp/contracts';

import {createAccount} from '../data/account.data';
import {REFRESH_RESULT} from '../data/bank-connection.data';
import {reportScope} from '../data/report-scope.data';
import {API_URL} from '../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  FILE_IMPORT_OFF,
  SETTLED_REPORTING_CURRENCY,
  bankProvider,
  fulfillJson,
  fulfillRedirect,
  mockApi,
  mockEmptyHome,
} from './api-mocks';
import {themeColour} from './panel-chart';
import {exampleNlIban} from './statement-files';

const BANK_CONNECTION_LINE =
  "Bank connection by Enable Banking Oy, an account information service provider registered with the Finnish Financial Supervisory Authority. Wisp can only read your accounts. It can't move money.";

export const CONNECTING_BANK = {name: 'Example Bank', country: 'NL'};
export const AUTHORIZATION_URL = 'https://bank.example.test/authorize';

export async function mockConnect(
  page: Page,
  baseURL: string | undefined,
  result: () => string,
  bankData: (data: TestBankDataRequest) => Promise<unknown>,
) {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [CONNECTING_BANK]);
  const authorizations: unknown[] = [];
  await bankProvider(page, `${API_URL}/bank-connections/authorize`, (route) => {
    authorizations.push(route.request().postDataJSON());
    return fulfillJson<BankConnectionAuthorizationResponse>(
      route,
      {authorizationUrl: AUTHORIZATION_URL},
      201,
    );
  });
  await bankProvider(page, AUTHORIZATION_URL, async (route) => {
    const answer = result();
    if (answer === 'connected')
      await bankData({
        bankName: CONNECTING_BANK.name,
        syncStatus: 'SUCCEEDED',
        accounts: [{name: 'Example Holder', iban: exampleNlIban(4300)}],
      });
    return fulfillRedirect(route, new URL(`/accounts?result=${answer}`, baseURL).toString());
  });
  return authorizations;
}

export async function expectBankConnectionLine(scope: Locator) {
  await expect(scope).toContainText(BANK_CONNECTION_LINE);
  await expect(scope.getByRole('link', {name: 'Enable Banking Oy'})).toHaveAttribute(
    'href',
    /^https:\/\/euclid\.eba\.europa\.eu\/register\/pir\//,
  );
}

export async function expectLogoPlate(plates: Locator) {
  const page = plates.page();
  const plate = await themeColour(page, 'bank-mark-plate');
  const shown = await plates.count();
  expect(shown).toBeGreaterThan(0);
  await expect
    .poll(() =>
      plates.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).backgroundColor),
      ),
    )
    .toEqual(Array.from({length: shown}, () => plate));
}

export async function chooseDeleteEverything(dialog: Locator) {
  await dialog.getByText('Delete everything', {exact: true}).click();
  await expect(dialog.getByRole('radio', {name: /^Delete everything/})).toBeChecked();
  await dialog.getByRole('textbox', {name: 'Type DELETE to confirm'}).fill('DELETE');
}

export async function routeMockedBankApp(page: Page, baseURL: string | undefined) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === API_URL && url.pathname === '/accounts/me') {
      return fulfillJson<Account>(route, createAccount());
    }
    if (url.origin === API_URL && url.pathname === '/accounts/me/ai-allowance')
      return fulfillJson<AiAllowance>(route, {left: 20_000, max: 20_000, dailyRefill: 100});
    if (url.origin === API_URL && url.pathname === '/bank-connections/aspsps')
      return fulfillJson<BankConnectionAspsp[]>(route, []);
    if (url.origin === API_URL && url.pathname === '/bank-connections/join-candidates')
      return fulfillJson<BankAccountJoinCandidate[]>(route, []);
    if (url.origin === API_URL && url.pathname === '/bank-transactions/balance-trend')
      return fulfillJson<ScopedBankBalanceTrend>(route, {
        baseCurrency: 'EUR',
        interval: 'month',
        periods: [],
        knownDays: null,
        scope: reportScope(url.searchParams.get('from'), null),
      });
    if (url.origin === API_URL && url.pathname === '/bank-connections/coverage')
      return fulfillJson<DataCoverage>(route, {
        from: url.searchParams.get('asOf')!,
        to: url.searchParams.get('asOf')!,
        lastCoveredDay: null,
        accounts: [],
      });
    if (url.origin === API_URL && url.pathname === '/health') return route.fulfill({status: 200});
    if (url.origin === API_URL && url.pathname === '/bank-imports')
      return fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404);
    if (url.origin === API_URL && url.pathname === '/reporting-currency')
      return fulfillJson<ReportingCurrency>(route, SETTLED_REPORTING_CURRENCY);
    if (url.origin === API_URL && url.pathname === '/bank-transactions/review-counts')
      return fulfillJson<BankTransactionReviewCounts>(route, EMPTY_REVIEW_COUNTS);
    if (url.origin === API_URL && url.pathname === '/closed-tasks')
      return fulfillJson<ClosedTaskList>(route, {tasks: []});
    if (url.origin === API_URL && url.pathname.endsWith('/refresh'))
      return fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    if (url.origin === API_URL && url.pathname === '/notifications')
      return fulfillJson<NotificationSettings>(route, {
        publicKey: null,
        preferences: {bankConnections: true},
      });
    if (url.origin === API_URL && url.pathname === '/support-banner')
      return fulfillJson<SupportBanner>(route, {text: null});
    if (url.origin === API_URL && url.pathname === '/error-tracking')
      return fulfillJson<ErrorTrackingConfig>(route, {dsn: null});
    if (url.origin === API_URL && url.pathname === '/web-vitals')
      return route.fulfill({status: 204});
    if (url.origin === API_URL && url.pathname === '/data-exports/latest')
      return fulfillJson<LatestDataExportResponse>(route, {export: null});
    if (url.origin === API_URL && url.pathname === '/import-reminders')
      return fulfillJson<ImportReminderList>(route, {reminders: []});
    if (url.origin === API_URL && url.pathname === '/auth/change-email')
      return fulfillJson<PendingEmailChange>(route, {pending: null});
    if (url.origin === API_URL && url.pathname === '/auth/sessions')
      return fulfillJson<Session[]>(route, []);
    await route.abort('blockedbyclient');
    throw new Error(`Unmocked request: ${route.request().method()} ${url}`);
  });
  await mockEmptyHome(page);
}

export async function keepConnectingBank(page: Page, bank: {name: string; country: string}) {
  const me = await page.request.get(`${API_URL}/accounts/me`);
  const {id: accountId} = (await me.json()) as Account;
  await page.evaluate(
    (saved) => sessionStorage.setItem('wisp-connecting-bank', JSON.stringify(saved)),
    {...bank, accountId},
  );
}

export const bankLogoPath = (name: string, country: string) =>
  `/bank-connections/aspsps/logos/${country}/${Buffer.from(name).toString('base64url')}`;

const MONOCHROME_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect x="8" y="8" width="144" height="24" fill="#000"/></svg>';

export async function mockBankLogos(
  page: Page,
  banks: {name: string; country: string; logoUrl: string}[],
) {
  const listed = banks.map(({name, country}) => ({
    name,
    country,
    logo: {metadataUrl: bankLogoPath(name, country)},
  }));
  await mockApi<BankConnectionAspsp[]>(page, `${API_URL}/bank-connections/aspsps`, listed);
  for (const {name, country, logoUrl} of banks)
    await mockApi<BankLogo>(page, `${API_URL}${bankLogoPath(name, country)}`, {url: logoUrl});
  await bankProvider(page, 'https://enablebanking.com/brands/NL/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: {'Access-Control-Allow-Origin': '*'},
      body: MONOCHROME_LOGO_SVG,
    }),
  );
}
