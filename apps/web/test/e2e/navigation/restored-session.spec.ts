import type {Request} from '@playwright/test';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {EMPTY_REVIEW_COUNTS, fulfillJson} from '../../utils/api-mocks';

const profilePath = '/settings/profile';

test.skip(
  ({browserName}) => browserName === 'webkit',
  'Playwright WebKit loads a new document on Back',
);
test.use({
  storageState: {cookies: [], origins: []},
  serviceWorkers: 'block',
  channel: async ({browserName}, provide) => {
    // Playwright's default Chromium headless shell loads a new document on Back.
    await provide(browserName === 'chromium' ? 'chromium' : undefined);
  },
  launchOptions: {
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
    firefoxUserPrefs: {
      // Playwright disables the cache. Some Firefox versions also allow beforeunload listeners.
      'fission.bfcacheInParent': true,
      'docshell.shistory.bfcache.ship_allow_beforeunload_listeners': false,
    },
  },
});

for (const {title, status, switchesAccount} of [
  {title: 'Back restores the profile with a valid session and its data intact', status: 200},
  {title: 'Back sends a restored profile with a revoked session to login', status: 401},
  {
    title: 'Back restores the profile with the new account and its data',
    status: 200,
    switchesAccount: true,
  },
]) {
  test(title, async ({page, accountSettingsPage}) => {
    const account = createAccount();
    const restoredAccount = switchesAccount
      ? createAccount({id: '00000000-0000-4000-8000-000000000002', name: 'Example Second Owner'})
      : account;
    let accountStatus = 200;
    let activeAccount = account;
    await page.route('**/accounts/me', (route) =>
      accountStatus === 401
        ? fulfillJson(route, {message: 'Unauthorized'}, 401)
        : fulfillJson(route, activeAccount),
    );
    await page.route('**/bank-transactions/review-counts', (route) =>
      fulfillJson(route, {
        ...EMPTY_REVIEW_COUNTS,
        needsReview: activeAccount === account ? 3 : 7,
        needsAttention: activeAccount === account ? 3 : 7,
      }),
    );

    let restored: boolean | undefined;
    let restoredView:
      | {path: string; name: string | null; reviewLabel: string | null; heading: string | null}
      | undefined;
    const server = createServer((request, response) => {
      if (request.method === 'POST' && request.url?.startsWith('/pageshow/')) {
        restored = request.url === '/pageshow/true';
        response.writeHead(204).end();
      } else if (request.method === 'POST' && request.url?.startsWith('/view?')) {
        const view = new URLSearchParams(request.url.slice('/view?'.length));
        restoredView = {
          path: view.get('path') ?? '',
          name: view.get('name'),
          reviewLabel: view.get('reviewLabel'),
          heading: view.get('heading'),
        };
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
      // Firefox can restore the document without giving Playwright a frame to inspect.
      await page.addInitScript(
        ({profilePath, otherSite}) => {
          window.addEventListener('pageshow', (event) => {
            if (!event.isTrusted || location.pathname !== profilePath) return;
            navigator.sendBeacon(`${otherSite}/pageshow/${event.persisted}`);
            if (!event.persisted) return;
            let lastView: string | undefined;
            const reportView = () => {
              const view = new URLSearchParams({
                path: location.pathname,
                name: document.querySelector('[data-testid="edit-name-button"]')?.textContent ?? '',
                reviewLabel:
                  document
                    .querySelector('nav[aria-label="Primary"] a[href="/transactions"]')
                    ?.getAttribute('aria-label') ?? '',
                heading: document.querySelector('h1')?.textContent ?? '',
              }).toString();
              if (lastView === view) return;
              lastView = view;
              navigator.sendBeacon(`${otherSite}/view?${view}`);
            };
            const observer = new MutationObserver(reportView);
            observer.observe(document.body, {
              subtree: true,
              childList: true,
              characterData: true,
              attributeFilter: ['aria-label'],
            });
            window.addEventListener('pagehide', () => observer.disconnect(), {once: true});
            reportView();
          });
        },
        {profilePath, otherSite},
      );

      const checkedStatuses: number[] = [];
      const inFlight = new Set<Request>();
      page.on('request', (request) => inFlight.add(request));
      page.on('requestfinished', (request) => inFlight.delete(request));
      page.on('requestfailed', (request) => inFlight.delete(request));
      const {editNameButton} = accountSettingsPage;
      await page.goto(profilePath);
      await expect.poll(() => restored).toBe(false);
      await expect(editNameButton).toContainText(account.name);
      page.on('response', (response) => {
        if (new URL(response.url()).pathname === '/accounts/me')
          checkedStatuses.push(response.status());
      });
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
      await page.getByRole('link', {name: 'Appearance', exact: true}).first().click();
      await expect(page.getByRole('heading', {name: 'Theme', exact: true})).toBeVisible();
      await page.goBack();
      await expect(editNameButton).toContainText(account.name);
      await expect(page.getByRole('link', {name: 'Transactions, 3 to check'})).toBeVisible();

      await expect
        .poll(() => [...inFlight].map((request) => new URL(request.url()).pathname))
        .toEqual([]);
      expect(checkedStatuses).toEqual([]);
      await page.goto(otherSite);
      await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
      accountStatus = status;
      activeAccount = restoredAccount;
      await page.evaluate(() => window.history.back());
      await expect.poll(() => restored).toBe(true);
      await expect.poll(() => checkedStatuses).toEqual([status]);

      if (status === 401) {
        await expect
          .poll(() => restoredView)
          .toMatchObject({
            path: '/login',
            heading: 'Log in to Wisp',
          });
      } else {
        await expect
          .poll(() => restoredView)
          .toMatchObject({
            path: profilePath,
            name: expect.stringContaining(restoredAccount.name),
            reviewLabel: switchesAccount ? 'Transactions, 7 to check' : 'Transactions, 3 to check',
          });
      }
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
}
