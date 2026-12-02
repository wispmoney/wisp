import type {Page, Route} from '@playwright/test';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {mockJson} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

const start = '/settings/appearance';
const pending = '/settings/security';
const destination = '/example-destination';
const appearanceChunk = '**/assets/appearance-*.js';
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
  await page.goto(start);
  const downloading = page.waitForRequest(securityChunk);
  await page.getByRole('link', {name: 'Security', exact: true}).first().click();
  await downloading;
  await expect(page).toHaveURL(pending);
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

function missingChunkMessageOnLeave(page: Page, message: string) {
  return page.evaluate((message) => {
    window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
    const payload = new Error(message);
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), {payload}));
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return payload.message;
  }, message);
}

async function expectFailureMessage(page: Page) {
  const message = page.getByText('Something went wrong!', {exact: true});
  await expect(message).toBeVisible();
  expect(await countAfterToasts(page, message)).toBe(1);
}

async function expectMissingChunkRecovery(page: Page, documents: string[]) {
  await expect.poll(() => documents).toEqual([start, pending]);
  await expectFailureMessage(page);
  expect(documents).toEqual([start, pending]);
  expect(await reloadKeys(page)).toHaveLength(1);
}

test.use({
  storageState: {cookies: [], origins: []},
  serviceWorkers: 'block',
  launchOptions: {
    firefoxUserPrefs: {
      // Playwright disables the cache. Some Firefox versions also allow beforeunload listeners.
      'fission.bfcacheInParent': true,
      'docshell.shistory.bfcache.ship_allow_beforeunload_listeners': false,
    },
  },
});

test.beforeEach(async ({page}) => {
  await mockJson(page, '**/accounts/me', createAccount());
});

test('Back restores an idle page from the back-forward cache', async ({browserName, page}) => {
  test.skip(browserName !== 'firefox', 'Exercises Firefox cache eligibility');

  let restored: boolean | undefined;
  const server = createServer((request, response) => {
    if (request.method === 'POST' && request.url?.startsWith('/pageshow/')) {
      restored = request.url === '/pageshow/true';
      response.writeHead(204).end();
    } else {
      response
        .writeHead(200, {'Content-Type': 'text/html'})
        .end('<!doctype html><h1>Example destination</h1>');
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const otherSite = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // On a cache restore Firefox may not send Playwright a navigation commit or load event.
    await page.addInitScript(
      ({start, otherSite}) => {
        if (location.pathname === start) {
          window.addEventListener('pageshow', (event) => {
            navigator.sendBeacon(`${otherSite}/pageshow/${event.persisted}`);
          });
        }
      },
      {start, otherSite},
    );

    await page.goto(start);
    await expect.poll(() => restored).toBe(false);
    await page.getByRole('link', {name: 'Profile', exact: true}).first().click();
    await expect(page.getByTestId('edit-name-button')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', {name: 'Theme', exact: true})).toBeVisible();

    await page.goto(otherSite);
    await page.evaluate(() => window.history.back());
    await expect.poll(() => restored).toBe(true);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('the first page tracks leave attempts while its chunk is loading', async ({page}) => {
  const message = 'error loading dynamically imported module: Example route';
  const releaseChunk = await holdResponse(page, appearanceChunk, (route) => route.fallback());
  try {
    const downloading = page.waitForRequest(appearanceChunk);
    await page.goto(start, {waitUntil: 'domcontentloaded'});
    await downloading;
    expect(await missingChunkMessageOnLeave(page, message)).toBe(
      `Document navigation interrupted the import: ${message}`,
    );

    const account = '**/accounts/me';
    const releaseAccount = await holdResponse(page, account, (route) => route.fallback());
    try {
      const checkingSession = page.waitForRequest(account);
      releaseChunk();
      await checkingSession;
      expect(await missingChunkMessageOnLeave(page, message)).toBe(message);
    } finally {
      releaseAccount();
    }
  } finally {
    releaseChunk();
  }
});

for (const {title, delay} of [
  {title: 'leaving during a route download opens the new address', delay: 0},
  {title: 'leaving opens the new address when the route import rejects late', delay: 4000},
]) {
  test(title, async ({page}) => {
    const documents = documentRequests(page);
    await page.route(destination, (route) =>
      route.fulfill({contentType: 'text/html', body: '<h1>Example destination</h1>'}),
    );
    const release = await holdResponse(page, securityChunk, (route) =>
      delay > 0 ? route.fulfill({status: 404}) : route.fallback(),
    );

    try {
      await startRouteDownload(page);
      if (delay > 0) {
        await page.evaluate(async (delay) => {
          window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
          await new Promise((resolve) => window.setTimeout(resolve, delay));
        }, delay);
        release();
        await expectFailureMessage(page);
      }

      await page.goto(destination);
      await expect(page).toHaveURL(destination);
      await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
      expect(documents).toEqual([start, destination]);
      expect(await reloadKeys(page)).toEqual([]);
    } finally {
      release();
    }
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

  await page.goto(start);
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
    await expect(page).toHaveURL(pending);
    expect(documents).toEqual([start]);
    expect(await reloadKeys(page)).toEqual([]);
  } finally {
    release();
  }

  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});
