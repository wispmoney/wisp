import type {Locator, Page, Route} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {documentRequests} from '../../utils/documents';
import {countAfterToasts} from '../../utils/toasts';

const privacyPath = '/privacy';
const termsPath = '/terms';
const recurringPath = '/recurring';
const destination = '/example-destination';
const privacyChunk = '**/assets/privacy-*.js';
const loginChunk = '**/assets/login-*.js';
const termsChunk = '**/assets/terms-*.js';

function reloadKeys(page: Page) {
  return page.evaluate(() =>
    Object.keys(sessionStorage).filter((key) => key.startsWith('tanstack_router_reload:')),
  );
}

async function startRouteDownload(page: Page) {
  await page.goto(privacyPath);
  const downloading = page.waitForRequest(termsChunk);
  await page.getByRole('link', {name: 'Terms', exact: true}).first().click();
  await downloading;
  await expect(page).toHaveURL(termsPath);
}

async function holdResponse(page: Page, url: string, respond: (route: Route) => Promise<void>) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await respond(route);
  });
  return release;
}

function recordUncancelledLeave(page: Page) {
  return page.evaluate(() => {
    window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
  });
}

function mockDestination(page: Page) {
  return page.route(destination, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Example destination</h1>'}),
  );
}

async function navigateAndExpectDeparture(page: Page, documents: string[]) {
  await page.goto(destination);
  await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
  expect(documents).toEqual([privacyPath, destination]);
  expect(await reloadKeys(page)).toEqual([]);
}

async function expectFailureMessage(page: Page) {
  const message = page.getByText('Something went wrong!', {exact: true});
  await expect(message).toBeVisible();
  expect(await countAfterToasts(page, message)).toBe(1);
}

async function expectMissingChunkRecovery(page: Page, documents: string[]) {
  await expect.poll(() => documents).toEqual([privacyPath, termsPath]);
  await expectFailureMessage(page);
  expect(documents).toEqual([privacyPath, termsPath]);
  expect(await reloadKeys(page)).toHaveLength(1);
}

test.use({
  storageState: {cookies: [], origins: []},
  serviceWorkers: 'block',
});

test.beforeEach(async ({page}) => {
  await mockJson(page, '**/accounts/me', createAccount());
});

test('leaving during the first page preload opens the new address', async ({page}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releasePrivacy = await holdResponse(page, privacyChunk, (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "throw new TypeError('error loading dynamically imported module: Example route')",
    }),
  );

  try {
    const downloadingPrivacy = page.waitForRequest(privacyChunk);
    await page.goto(privacyPath, {waitUntil: 'domcontentloaded'});
    await downloadingPrivacy;
    await recordUncancelledLeave(page);
    releasePrivacy();
    await expectFailureMessage(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releasePrivacy();
  }
});

test('a missing login chunk during a leave does not reload the document', async ({page}) => {
  const documents = documentRequests(page);
  const releaseAccount = await holdResponse(page, '**/accounts/me', (route) =>
    fulfillJson(route, {message: 'Unauthorized'}, 401),
  );
  await page.route(loginChunk, (route) => route.fulfill({status: 404}));

  try {
    const checkingAccount = page.waitForRequest('**/accounts/me');
    await page.goto(recurringPath, {waitUntil: 'domcontentloaded'});
    await checkingAccount;
    await recordUncancelledLeave(page);
    releaseAccount();

    await expect(page).toHaveURL('/login');
    await expectFailureMessage(page);
    expect(await reloadKeys(page)).toEqual([]);
    expect(documents).toEqual([recurringPath]);
  } finally {
    releaseAccount();
  }
});

test('leaving while a client route is downloading opens the new address', async ({page}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseTerms = await holdResponse(page, termsChunk, (route) => route.fallback());

  try {
    await startRouteDownload(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releaseTerms();
  }
});

test('leaving opens the new address after a delayed chunk failure', async ({page}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseTerms = await holdResponse(page, termsChunk, (route) =>
    route.fulfill({status: 404}),
  );

  try {
    await startRouteDownload(page);
    await recordUncancelledLeave(page);
    await new Promise((resolve) => setTimeout(resolve, 4000));
    releaseTerms();
    await expectFailureMessage(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releaseTerms();
  }
});

for (const {input, followLink} of [
  {input: 'click', followLink: (link: Locator) => link.click()},
  {
    input: 'Enter',
    followLink: async (link: Locator) => {
      await link.focus();
      await link.press('Enter');
    },
  },
]) {
  test(`following a link with ${input} after a stopped leave recovers its missing chunk`, async ({
    page,
  }) => {
    const documents = documentRequests(page);
    await page.route(termsChunk, (route) => route.fulfill({status: 404}));

    await page.goto(privacyPath);
    const termsLink = page.getByRole('link', {name: 'Terms', exact: true}).first();
    await expect(termsLink).toBeVisible();
    await recordUncancelledLeave(page);
    await followLink(termsLink);
    await expectMissingChunkRecovery(page, documents);
  });
}

test('leaving preserves other preload failure payloads', async ({page}) => {
  const release = await holdResponse(page, termsChunk, (route) => route.fulfill({status: 404}));
  try {
    await startRouteDownload(page);
    const messages = await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
      const payloads = [
        {message: 'Example non-Error payload'},
        new Error('Example failure: error loading dynamically imported module'),
      ];
      return payloads.map((payload) => {
        window.dispatchEvent(Object.assign(new Event('vite:preloadError'), {payload}));
        return payload.message;
      });
    });
    expect(messages).toEqual([
      'Example non-Error payload',
      'Example failure: error loading dynamically imported module',
    ]);
  } finally {
    release();
  }
});

test('a missing route chunk reloads once per tab', async ({page}) => {
  const documents = documentRequests(page);
  let missingResponses = 0;
  await page.route(termsChunk, (route) => {
    missingResponses++;
    return route.fulfill({status: 404});
  });

  await page.goto(privacyPath);
  await page.getByRole('link', {name: 'Terms', exact: true}).first().click();
  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});

test('a missing route chunk reloads after cancelling a leave', async ({page}) => {
  const documents = documentRequests(page);
  let missingResponses = 0;
  const release = await holdResponse(page, termsChunk, async (route) => {
    missingResponses++;
    await route.fulfill({status: 404});
  });

  try {
    await startRouteDownload(page);
    await page.evaluate(() => {
      window.addEventListener('beforeunload', (event) => event.preventDefault(), {once: true});
    });

    const dialog = page.waitForEvent('dialog');
    await page.evaluate((path) => {
      window.setTimeout(() => location.assign(path), 0);
    }, destination);
    const prompt = await dialog;
    expect(prompt.type()).toBe('beforeunload');
    await prompt.dismiss();
    await expect(page).toHaveURL(termsPath);
    expect(documents).toEqual([privacyPath]);
    expect(await reloadKeys(page)).toEqual([]);
  } finally {
    release();
  }

  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});
