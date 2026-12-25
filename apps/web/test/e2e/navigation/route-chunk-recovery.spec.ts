import type {Locator, Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {failChunkLoad, holdRequests, outsideService} from '../../utils/api-mocks';
import {documentRequests} from '../../utils/documents';
import {countAfterToasts} from '../../utils/toasts';

const privacyPath = '/privacy';
const termsPath = '/terms';
const recurringPath = '/upcoming';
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

function recordUncancelledLeave(page: Page) {
  return page.evaluate(() => {
    window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
  });
}

function mockDestination(page: Page) {
  return outsideService(page, destination, (route) =>
    route.fulfill({contentType: 'text/html', body: '<h1>Example destination</h1>'}),
  );
}

async function expectDepartureTo(page: Page, documents: string[]) {
  await page.goto(destination);
  await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
  expect(documents).toEqual([privacyPath, destination]);
  expect(await reloadKeys(page)).toEqual([]);
}

async function expectFailureMessage(page: Page) {
  const message = page.getByRole('heading', {level: 1, name: 'This page stopped working'});
  await expect(message).toBeVisible();
  expect(await countAfterToasts(page, message)).toBe(1);
}

async function expectMissingChunkRecovery(page: Page, documents: string[]) {
  await expect.poll(() => documents).toEqual([privacyPath, termsPath]);
  await expectFailureMessage(page);
  expect(documents).toEqual([privacyPath, termsPath]);
  expect(await reloadKeys(page)).toHaveLength(1);
}

test.use({serviceWorkers: 'block'});

test('leaving during the first page preload opens the new address', async ({
  page,
  freshAccount: _account,
}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releasePrivacy = await holdRequests(page, privacyChunk, {
    then: (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: "throw new TypeError('error loading dynamically imported module: Example route')",
      }),
  });

  try {
    const downloadingPrivacy = page.waitForRequest(privacyChunk);
    await page.goto(privacyPath, {waitUntil: 'domcontentloaded'});
    await downloadingPrivacy;
    await recordUncancelledLeave(page);
    releasePrivacy();
    await expectFailureMessage(page);
    await expectDepartureTo(page, documents);
  } finally {
    releasePrivacy();
  }
});

test('a missing login chunk during a leave does not reload the document', async ({page}) => {
  const documents = documentRequests(page);
  const releaseAccount = await holdRequests(page, '**/accounts/me');
  await failChunkLoad(page, loginChunk);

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

test('leaving while a client route is downloading opens the new address', async ({
  page,
  freshAccount: _account,
}) => {
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseTerms = await holdRequests(page, termsChunk);

  try {
    await startRouteDownload(page);
    await expectDepartureTo(page, documents);
  } finally {
    releaseTerms();
  }
});

test('leaving opens the new address after a delayed chunk failure', async ({
  page,
  freshAccount: _account,
}) => {
  await page.clock.install();
  const documents = documentRequests(page);
  await mockDestination(page);
  const releaseTerms = await holdRequests(page, termsChunk, {
    then: (route) => route.fulfill({status: 404}),
  });

  try {
    await startRouteDownload(page);
    await recordUncancelledLeave(page);
    await page.clock.runFor(4000);
    releaseTerms();
    await expectFailureMessage(page);
    await expectDepartureTo(page, documents);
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
    freshAccount: _account,
  }) => {
    const documents = documentRequests(page);
    await failChunkLoad(page, termsChunk);

    await page.goto(privacyPath);
    const termsLink = page.getByRole('link', {name: 'Terms', exact: true}).first();
    await expect(termsLink).toBeVisible();
    await recordUncancelledLeave(page);
    await followLink(termsLink);
    await expectMissingChunkRecovery(page, documents);
  });
}

test('leaving preserves other preload failure payloads', async ({page, freshAccount: _account}) => {
  const release = await holdRequests(page, termsChunk, {
    then: (route) => route.fulfill({status: 404}),
  });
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

test('a missing route chunk reloads once per tab', async ({page, freshAccount: _account}) => {
  const documents = documentRequests(page);
  let missingResponses = 0;
  page.on('request', (request) => {
    if (/\/assets\/terms-[^/]*\.js$/.test(request.url())) missingResponses++;
  });
  await failChunkLoad(page, termsChunk);

  await page.goto(privacyPath);
  await page.getByRole('link', {name: 'Terms', exact: true}).first().click();
  await expect.poll(() => missingResponses).toBeGreaterThanOrEqual(2);
  await expectMissingChunkRecovery(page, documents);
});

test('a missing route chunk reloads after cancelling a leave', async ({
  page,
  freshAccount: _account,
}) => {
  const documents = documentRequests(page);
  let missingResponses = 0;
  const release = await holdRequests(page, termsChunk, {
    then: async (route) => {
      missingResponses++;
      await route.fulfill({status: 404});
    },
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
