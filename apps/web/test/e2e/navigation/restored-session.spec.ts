import type {Request} from '@playwright/test';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';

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

for (const {title, status} of [
  {title: 'Back restores the profile with a valid session and its data intact', status: 200},
  {title: 'Back sends a restored profile with a revoked session to login', status: 401},
]) {
  test(title, async ({page}) => {
    const account = createAccount();
    let accountStatus = 200;
    await page.route('**/accounts/me', (route) =>
      accountStatus === 401
        ? fulfillJson(route, {message: 'Unauthorized'}, 401)
        : fulfillJson(route, account),
    );

    let restored: boolean | undefined;
    let restoredView: {path: string; name: string | null; heading: string | null} | undefined;
    const server = createServer((request, response) => {
      if (request.method === 'POST' && request.url?.startsWith('/pageshow/')) {
        restored = request.url === '/pageshow/true';
        response.writeHead(204).end();
      } else if (request.method === 'POST' && request.url?.startsWith('/view?')) {
        const view = new URLSearchParams(request.url.slice('/view?'.length));
        restoredView = {
          path: view.get('path') ?? '',
          name: view.get('name'),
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
      const name = page.getByTestId('edit-name-button');
      await page.goto(profilePath);
      await expect.poll(() => restored).toBe(false);
      await expect(name).toContainText(account.name);
      page.on('response', (response) => {
        if (new URL(response.url()).pathname === '/accounts/me')
          checkedStatuses.push(response.status());
      });
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
      await page.getByRole('link', {name: 'Appearance', exact: true}).first().click();
      await expect(page.getByRole('heading', {name: 'Theme', exact: true})).toBeVisible();
      await page.goBack();
      await expect(name).toContainText(account.name);

      await expect
        .poll(() => [...inFlight].map((request) => new URL(request.url()).pathname))
        .toEqual([]);
      await page.goto(otherSite);
      await expect(page.getByRole('heading', {name: 'Example destination'})).toBeVisible();
      accountStatus = status;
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
            name: expect.stringContaining(account.name),
          });
      }
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
}
