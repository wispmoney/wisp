import type {Page, Request} from '@playwright/test';
import type {
  Account,
  ErrorTrackingConfig,
  TestBankDataRequest,
  TestBankDataResponse,
  WebVitalsReport,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {mockApi, outsideService} from '../../utils/api-mocks';

test.use({viewport: {width: 1280, height: 900}});

const TRACKER = 'https://errors.example.test';
const MARKER = 'Example failure thrown by the monitoring spec';

async function openShopOnAccount(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [{amount: '-12.50', bookingDate: '2026-10-05', description: 'Example Shop'}],
      },
    ],
  });
  const bankAccountId = bankAccounts[0].id;
  await page.goto(`/accounts?accountId=${bankAccountId}&search=Example%20Shop`);
  await expect(
    page.getByRole('region', {name: 'Transactions'}).getByRole('link', {name: /^Example Shop /}),
  ).toBeVisible();
  return bankAccountId;
}

function speedReports(page: Page) {
  const reports: WebVitalsReport[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/web-vitals')
      reports.push(request.postDataJSON() as WebVitalsReport);
  });
  return reports;
}

async function hidePage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test('an error goes to the tracker named by the server, with route templates and nothing from the address, cookies or account', async ({
  page,
  freshAccount,
  bankData,
}) => {
  // apps/web/docs/e2e-helpers.md, "Writing a spec": the E2E stack runs without an error tracker.
  await mockApi<ErrorTrackingConfig>(page, '**/error-tracking', {
    dsn: `https://e2e0web0key@errors.example.test/2`,
  });
  const sent: Request[] = [];
  await outsideService(page, `${TRACKER}/**`, async (route) => {
    sent.push(route.request());
    await route.fulfill({status: 200, contentType: 'application/json', body: '{}'});
  });
  await page
    .context()
    .addCookies([
      {name: 'example_cookie', value: 'cookie-secret-value', url: APP_ORIGIN_HEADERS.Origin},
    ]);

  async function throwUntilSent(message: string) {
    const envelopes = () =>
      sent.map((request) => request.postData() ?? '').filter((body) => body.includes(message));
    await expect
      .poll(async () => {
        await page.evaluate(
          (text) =>
            setTimeout(() => {
              throw new Error(text);
            }),
          message,
        );
        return envelopes().length;
      })
      .toBeGreaterThan(0);
    const envelope = envelopes()[0];
    return {envelope, event: JSON.parse(envelope.split('\n')[2]) as Record<string, unknown>};
  }

  const account = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
  const bankAccountId = await openShopOnAccount(page, bankData);
  const first = await throwUntilSent(`${MARKER} on the account page`);
  expect(first.event).toMatchObject({transaction: '/accounts'});
  await page
    .getByRole('navigation', {name: 'Primary'})
    .getByRole('link', {name: 'Recurring'})
    .click();
  await expect(page).toHaveURL(/\/recurring/);

  const {envelope, event} = await throwUntilSent(`${MARKER} on Recurring`);
  expect(event).toMatchObject({
    transaction: '/recurring',
    exception: {
      values: [expect.objectContaining({type: 'Error', value: `${MARKER} on Recurring`})],
    },
    breadcrumbs: [
      expect.objectContaining({
        category: 'navigation',
        data: {from: '/accounts', to: '/recurring'},
      }),
    ],
  });
  expect(event).not.toHaveProperty('request');
  expect(event).not.toHaveProperty('user');
  const stored = envelope.slice(envelope.indexOf('\n'));
  const userAgent = await page.evaluate(() => navigator.userAgent);
  expect(
    [
      account.id,
      bankAccountId,
      'Example Shop',
      'Example%20Shop',
      'cookie-secret-value',
      freshAccount.email,
      freshAccount.name,
      userAgent,
    ].filter((value) => stored.includes(value)),
  ).toEqual([]);
});

test("a signed-in page load's speed samples go to the API under the route it opened on", async ({
  page,
  bankData,
}) => {
  const reports = speedReports(page);

  const started = page.waitForRequest('**/error-tracking');
  // Browsers: input ends largest-paint tracking, so the page has drawn its rows first.
  await openShopOnAccount(page, bankData);
  await started;
  // web-vitals: settles LCP on the first trusted key or click and each metric on its own schedule.
  const metrics = () => reports.flatMap(({samples}) => samples.map(({metric}) => metric));
  await expect
    .poll(async () => {
      await page.keyboard.press('Shift');
      await hidePage(page);
      return metrics();
    })
    .toEqual(expect.arrayContaining(['TTFB', 'LCP']));

  expect(reports.map(({route}) => route)).toEqual(reports.map(() => '/accounts'));
  expect(new Set(metrics()).size).toBe(metrics().length);
  for (const {value} of reports.flatMap(({samples}) => samples))
    expect(value).toBeGreaterThanOrEqual(0);
});

test('a signed-out page load sends no speed samples', async ({page}) => {
  const reports = speedReports(page);

  const started = page.waitForRequest('**/error-tracking');
  await page.goto('/login');
  await expect(page.getByRole('textbox').first()).toBeVisible();
  await started;
  await page.keyboard.press('Shift');
  await hidePage(page);

  await page.evaluate(() => fetch('/manifest.webmanifest'));
  expect(reports).toEqual([]);
});
