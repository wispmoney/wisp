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

test('an error goes to the tracker named by the server, with its code, route templates and nothing from its message, the address, cookies or account', async ({
  page,
  freshAccount,
  bankData,
}) => {
  await mockApi<ErrorTrackingConfig>(page, '**/error-tracking', {
    dsn: `https://e2e0web0key@errors.example.test/2`,
  });
  const sent: Request[] = [];
  await outsideService(page, `${TRACKER}/**`, async (route) => {
    sent.push(route.request());
    await route.fulfill({status: 200});
  });
  await page
    .context()
    .addCookies([
      {name: 'example_cookie', value: 'cookie-secret-value', url: APP_ORIGIN_HEADERS.Origin},
    ]);

  async function throwUntilSent(transaction: string) {
    const envelopes = () =>
      sent
        .map((request) => request.postData() ?? '')
        .map((envelope) => ({
          envelope,
          event: JSON.parse(envelope.split('\n')[2]) as Record<string, unknown>,
        }))
        .filter(({event}) => event.transaction === transaction);
    await expect
      .poll(async () => {
        // Sentry: drops an error identical to the last one it sent.
        await page.evaluate(
          (text) =>
            setTimeout(() => {
              throw Object.assign(new Error(text), {code: 'example_refused'});
            }),
          `Not a two-decimal amount: Example Shop 12.50 on ${transaction}`,
        );
        return envelopes().length;
      })
      .toBeGreaterThan(0);
    return envelopes()[0];
  }

  const account = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
  const bankAccountId = await openShopOnAccount(page, bankData);
  await throwUntilSent('/accounts');
  await page
    .getByRole('navigation', {name: 'Primary'})
    .getByRole('link', {name: 'Upcoming'})
    .click();
  await expect(page).toHaveURL(/\/upcoming/);

  const {envelope, event} = await throwUntilSent('/upcoming');
  expect(event).toMatchObject({
    transaction: '/upcoming',
    exception: {
      values: [expect.objectContaining({type: 'Error', value: 'example_refused on /upcoming'})],
    },
    breadcrumbs: [
      expect.objectContaining({
        category: 'navigation',
        data: {from: '/accounts', to: '/upcoming'},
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
      '12.50',
      'cookie-secret-value',
      freshAccount.email,
      freshAccount.name,
      userAgent,
    ].filter((value) => stored.includes(value)),
  ).toEqual([]);
});

test('a page that breaks shows its message, and its error goes to the tracker without its text', async ({
  page,
  freshAccount: _account,
}) => {
  await mockApi<ErrorTrackingConfig>(page, '**/error-tracking', {
    dsn: `https://e2e0web0key@errors.example.test/2`,
  });
  const sent: string[] = [];
  await outsideService(page, `${TRACKER}/**`, async (route) => {
    sent.push(route.request().postData() ?? '');
    await route.fulfill({status: 200});
  });
  await outsideService(page, '**/assets/upcoming-*.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "throw new RangeError('Example Shop 12.50')",
    }),
  );
  const started = page.waitForResponse('**/error-tracking');
  await page.goto('/');
  await started;
  await page
    .getByRole('navigation', {name: 'Primary'})
    .getByRole('link', {name: 'Upcoming'})
    .click();
  await expect(page.getByRole('heading', {level: 1})).toHaveText('This page stopped working');
  await expect
    .poll(() => sent.filter((envelope) => envelope.includes('RangeError')).length)
    .toBe(1);
  expect(sent.join()).not.toContain('Example Shop');
});

test("a signed-in page load's speed samples go to the API under the route it opened on", async ({
  page,
  bankData,
}) => {
  const reports = speedReports(page);

  const started = page.waitForRequest('**/error-tracking');
  // Browsers: input ends largest-paint tracking.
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
