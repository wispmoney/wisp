import type {Page} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {mockJson} from '../../utils/api-mocks';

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

test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockJson(page, '**/accounts/me', createAccount());
  await mockJson(page, '**/auth/sessions', []);
  await mockJson(page, '**/health', {status: 'ok'});
});

test('leaving during a route download opens the new address', async ({page}) => {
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
    await page.goto(start);
    const downloading = page.waitForRequest(securityChunk);
    await page.getByRole('link', {name: 'Security', exact: true}).first().click();
    await downloading;
    await expect(page).toHaveURL(pending);

    const navigationError = await page.goto(destination).then(
      () => null,
      (error: Error) => error.message,
    );
    expect(navigationError).toBeNull();
    await expect(page).toHaveURL(destination);
    await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
    expect(documents).toEqual([start, destination]);
    expect(await reloadKeys(page)).toEqual([]);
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
  await expect(page.getByText('Something went wrong!', {exact: true})).toBeVisible();
  expect(documents).toEqual([start, pending]);
  expect(await reloadKeys(page)).toHaveLength(1);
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
    await page.goto(start);
    const downloading = page.waitForRequest(securityChunk);
    await page.getByRole('link', {name: 'Security', exact: true}).first().click();
    await downloading;
    await expect(page).toHaveURL(pending);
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
  await expect(page.getByText('Something went wrong!', {exact: true})).toBeVisible();
  expect(documents).toEqual([start, pending]);
  expect(await reloadKeys(page)).toHaveLength(1);
});
