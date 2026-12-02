import type {Page, Request} from '@playwright/test';
import type {ErrorTrackingConfig, WebVitalsReport} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';

test.use({storageState: {cookies: [], origins: []}, viewport: {width: 1280, height: 900}});

const ACCOUNT_ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const ACCOUNT_PAGE = `/accounts/${ACCOUNT_ID}?search=Example%20Shop`;
const TRACKER = 'https://errors.example.test';
const MARKER = 'Example failure thrown by the monitoring spec';

function mockApi(page: Page, url: string, body: unknown, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body, status)
      : route.continue(),
  );
}

async function signIn(page: Page) {
  await mockApi(page, '**/health', {status: 'ok'});
  await mockApi(page, '**/accounts/me', createAccount({id: ACCOUNT_ID}));
}

/** Hides the page as switching tabs or closing it does, which is when speed samples are sent. */
async function hidePage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test('an error goes to the tracker named by the server, with route templates and nothing from the address, cookies or account', async ({
  page,
}) => {
  await signIn(page);
  await mockApi(page, '**/error-tracking', {
    dsn: `https://e2e0web0key@errors.example.test/2`,
  } satisfies ErrorTrackingConfig);
  const sent: Request[] = [];
  await page.route(`${TRACKER}/**`, async (route) => {
    sent.push(route.request());
    await route.fulfill({status: 200, contentType: 'application/json', body: '{}'});
  });
  await page
    .context()
    .addCookies([
      {name: 'example_cookie', value: 'cookie-secret-value', url: 'http://localhost:5173'},
    ]);

  /** Throws `message` in the page until the tracker has received it, and returns its envelopes. */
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

  await page.goto(ACCOUNT_PAGE);
  // Error tracking loads after the page, so the first error shows it has started.
  const first = await throwUntilSent(`${MARKER} on the account page`);
  expect(first.event).toMatchObject({transaction: '/accounts/$accountId'});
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
        data: {from: '/accounts/$accountId', to: '/recurring'},
      }),
    ],
  });
  expect(event).not.toHaveProperty('request');
  expect(event).not.toHaveProperty('user');
  const stored = envelope.slice(envelope.indexOf('\n'));
  const userAgent = await page.evaluate(() => navigator.userAgent);
  expect(
    [
      ACCOUNT_ID,
      'Example Shop',
      'Example%20Shop',
      'cookie-secret-value',
      'user@example.com',
      userAgent,
    ].filter((value) => stored.includes(value)),
  ).toEqual([]);
});

test("a signed-in page load's speed samples go to the API under the route it opened on", async ({
  page,
}) => {
  await signIn(page);
  const reports: WebVitalsReport[] = [];
  await page.route('**/web-vitals', async (route) => {
    reports.push(route.request().postDataJSON() as WebVitalsReport);
    await route.fulfill({status: 204});
  });

  const started = page.waitForRequest('**/error-tracking');
  await page.goto(ACCOUNT_PAGE);
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await started;
  // Input ends the browser's largest-paint tracking, so the page settles first.
  await page.waitForLoadState('networkidle');
  // The library settles LCP on the first trusted key or click and each metric on its own schedule, so press and hide
  // until both samples have gone out.
  const metrics = () => reports.flatMap(({samples}) => samples.map(({metric}) => metric));
  await expect
    .poll(async () => {
      await page.keyboard.press('Shift');
      await hidePage(page);
      return metrics();
    })
    .toEqual(expect.arrayContaining(['TTFB', 'LCP']));

  expect(reports.map(({route}) => route)).toEqual(reports.map(() => '/accounts/$accountId'));
  expect(new Set(metrics()).size).toBe(metrics().length);
  for (const {value} of reports.flatMap(({samples}) => samples))
    expect(value).toBeGreaterThanOrEqual(0);
});

test('a signed-out page load sends no speed samples', async ({page}) => {
  let reports = 0;
  await page.route('**/web-vitals', async (route) => {
    reports += 1;
    await route.fulfill({status: 204});
  });

  await mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
  // Monitoring asks for the error tracker as it starts measuring.
  const started = page.waitForRequest('**/error-tracking');
  await page.goto('/login');
  await expect(page.getByRole('textbox').first()).toBeVisible();
  await started;
  await page.keyboard.press('Shift');
  await hidePage(page);

  // The report would be sent while hiding; a later request, answered after it, proves none went out.
  await page.evaluate(() => fetch('/manifest.webmanifest'));
  expect(reports).toBe(0);
});
