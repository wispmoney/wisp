import type {Locator, Page, Route} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

const appearancePath = '/settings/appearance';
const securityPath = '/settings/security';
const destination = '/example-destination';
const appearanceChunk = '**/assets/appearance-*.js';
const loginChunk = '**/assets/login-*.js';
const securityChunk = '**/assets/security-*.js';

function documentRequests(page: Page) {
  const paths: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      paths.push(new URL(request.url()).pathname);
    }
  });
  return paths;
}

function reloadKeys(page: Page) {
  return page.evaluate(() =>
    Object.keys(sessionStorage).filter((key) => key.startsWith('tanstack_router_reload:')),
  );
}

async function startRouteDownload(page: Page) {
  await page.goto(appearancePath);
  const downloading = page.waitForRequest(securityChunk);
  await page.getByRole('link', {name: 'Security', exact: true}).first().click();
  await downloading;
  await expect(page).toHaveURL(securityPath);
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
  expect(documents).toEqual([appearancePath, destination]);
  expect(await reloadKeys(page)).toEqual([]);
}

async function expectFailureMessage(page: Page) {
  const message = page.getByText('Something went wrong!', {exact: true});
  await expect(message).toBeVisible();
  expect(await countAfterToasts(page, message)).toBe(1);
}

async function expectMissingChunkRecovery(page: Page, documents: string[]) {
  await expect.poll(() => documents).toEqual([appearancePath, securityPath]);
  await expectFailureMessage(page);
  expect(documents).toEqual([appearancePath, securityPath]);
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
  const releaseAppearance = await holdResponse(page, appearanceChunk, (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "throw new TypeError('error loading dynamically imported module: Example route')",
    }),
  );

  try {
    const downloadingAppearance = page.waitForRequest(appearanceChunk);
    await page.goto(appearancePath, {waitUntil: 'domcontentloaded'});
    await downloadingAppearance;
    await recordUncancelledLeave(page);
    releaseAppearance();
    await expectFailureMessage(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releaseAppearance();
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
    await page.goto(appearancePath, {waitUntil: 'domcontentloaded'});
    await checkingAccount;
    await recordUncancelledLeave(page);
    releaseAccount();

    await expect(page).toHaveURL('/login');
    await expectFailureMessage(page);
    expect(await reloadKeys(page)).toEqual([]);
    expect(documents).toEqual([appearancePath]);
  } finally {
    releaseAccount();
  }
});

test('leaving while a client route is downloading opens the new address', async ({page}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseSecurity = await holdResponse(page, securityChunk, (route) => route.fallback());

  try {
    await startRouteDownload(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releaseSecurity();
  }
});

test('leaving opens the new address after a delayed chunk failure', async ({page}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseSecurity = await holdResponse(page, securityChunk, (route) =>
    route.fulfill({status: 404}),
  );

  try {
    await startRouteDownload(page);
    await recordUncancelledLeave(page);
    await new Promise((resolve) => setTimeout(resolve, 4000));
    releaseSecurity();
    await expectFailureMessage(page);
    await navigateAndExpectDeparture(page, documents);
  } finally {
    releaseSecurity();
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
    await page.route(securityChunk, (route) => route.fulfill({status: 404}));

    await page.goto(appearancePath);
    const securityLink = page.getByRole('link', {name: 'Security', exact: true}).first();
    await expect(securityLink).toBeVisible();
    await recordUncancelledLeave(page);
    await followLink(securityLink);
    await expectMissingChunkRecovery(page, documents);
  });
}

test('a missing route chunk reloads after a page is restored', async ({page}) => {
  const documents = documentRequests(page);
  const release = await holdResponse(page, securityChunk, (route) => route.fulfill({status: 404}));

  try {
    await startRouteDownload(page);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
      window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
      window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
    });
  } finally {
    release();
  }

  await expectMissingChunkRecovery(page, documents);
});

test('leaving preserves other preload failure payloads', async ({page}) => {
  const release = await holdResponse(page, securityChunk, (route) => route.fulfill({status: 404}));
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
  await page.route(securityChunk, (route) => {
    missingResponses++;
    return route.fulfill({status: 404});
  });

  await page.goto(appearancePath);
  await page.getByRole('link', {name: 'Security', exact: true}).first().click();
  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});

test('a missing route chunk reloads after cancelling a leave', async ({page}) => {
  const documents = documentRequests(page);
  let missingResponses = 0;
  const release = await holdResponse(page, securityChunk, async (route) => {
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
    await expect(page).toHaveURL(securityPath);
    expect(documents).toEqual([appearancePath]);
    expect(await reloadKeys(page)).toEqual([]);
  } finally {
    release();
  }

  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});
