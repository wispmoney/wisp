import type {Page} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {mockJson} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

const start = '/settings/appearance';
const pending = '/settings/security';
const destination = '/example-destination';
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

async function expectFailureMessage(page: Page) {
  const message = page.getByText('Something went wrong!', {exact: true});
  await expect(message).toBeVisible();
  expect(await countAfterToasts(page, message)).toBe(1);
}

async function expectMissingChunkRecovery(page: Page, documents: string[], paths: string[]) {
  await expect.poll(() => documents).toEqual(paths);
  await expectFailureMessage(page);
  expect(documents).toEqual(paths);
  expect(await reloadKeys(page)).toHaveLength(1);
}

test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockJson(page, '**/accounts/me', createAccount());
  await mockJson(page, '**/auth/sessions', []);
  await mockJson(page, '**/health', {status: 'ok'});
});

for (const {title, delay} of [
  {title: 'leaving during a route download opens the new address', delay: 0},
  {title: 'leaving opens the new address when the route import rejects late', delay: 4000},
]) {
  test(title, async ({page, browserName}) => {
    test.skip(delay > 0 && browserName !== 'webkit', 'WebKit aborts the import during departure.');
    const documents = documentRequests(page);
    await page.route(destination, (route) =>
      route.fulfill({contentType: 'text/html', body: '<h1>Example destination</h1>'}),
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(securityChunk, async (route) => {
      await held;
      await route.fallback();
    });

    try {
      await startRouteDownload(page);
      if (delay > 0) {
        await page.evaluate(async (delay) => {
          // WebKit ties the native import rejection to navigation, so deliver beforeunload early.
          window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
          window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), {
            capture: true,
            once: true,
          });
          await new Promise((resolve) => window.setTimeout(resolve, delay));
        }, delay);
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

test('a missing route chunk reloads after a page is restored', async ({page, browserName}) => {
  test.skip(
    browserName !== 'webkit',
    'WebKit uses the same error for aborted and missing imports.',
  );
  const documents = documentRequests(page);
  await page.route(securityChunk, (route) => route.fulfill({status: 404}));

  await page.goto(start);
  await expect(page.getByRole('link', {name: 'Security', exact: true}).first()).toBeVisible();
  await page.evaluate(() => {
    // Playwright does not restore this WebKit document from its back-forward cache.
    window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  });
  await page.getByRole('link', {name: 'Security', exact: true}).first().click();

  await expectMissingChunkRecovery(page, documents, [start, pending]);
});

test('leaving preserves other preload failure payloads', async ({page}) => {
  await page.goto(start);
  await expect(page.getByRole('link', {name: 'Security', exact: true}).first()).toBeVisible();
  const messages = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
    const payloads = [{message: 'Importing a module script failed.'}, new Error('Example failure')];
    return payloads.map((payload) => {
      window.dispatchEvent(Object.assign(new Event('vite:preloadError'), {payload}));
      return payload.message;
    });
  });
  expect(messages).toEqual(['Importing a module script failed.', 'Example failure']);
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
  await expectMissingChunkRecovery(page, documents, [start, pending]);
});

test('a missing route chunk reloads after cancelling a leave', async ({page}) => {
  const documents = documentRequests(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let missingResponses = 0;
  await page.route(securityChunk, async (route) => {
    await held;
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
  await expectMissingChunkRecovery(page, documents, [start, pending]);
});
