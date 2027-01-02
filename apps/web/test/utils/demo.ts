import type {Page} from '@playwright/test';

import {API_URL, APP_ORIGIN_HEADERS, expect} from '../fixtures';
import {outsideService} from './api-mocks';

const SITE = process.env.VITE_SITE_URL!;
const OTHER_SITE = 'http://other.example';

const html = (body: string) => ({
  contentType: 'text/html',
  body: `<!doctype html><title>Example site</title>${body}`,
});

// Base UI: an open modal hides the strip from assistive tech but not from sight.
export const demoStrip = (page: Page) =>
  page.getByRole('complementary', {name: 'Demo', exact: true, includeHidden: true});
export const signUpFree = (page: Page) =>
  page.getByRole('link', {name: 'Sign up free', exact: true}).filter({visible: true});
export const busyPage = (page: Page) => page.getByRole('heading', {name: 'The demo is busy'});
export const offer = (page: Page) => page.getByRole('heading', {name: 'Try the demo', level: 1});
export const startButton = (page: Page) =>
  page.getByRole('main').getByRole('button', {name: 'Try the demo', exact: true});

async function openFrom(page: Page, site: string, to: string) {
  await outsideService(page, `${site}/**`, (route) =>
    route.fulfill(
      html(
        new URL(route.request().url()).pathname === '/busy'
          ? '<h1>The demo is busy</h1>'
          : `<a href="${new URL(to, APP_ORIGIN_HEADERS.Origin).href}">Try the demo</a>`,
      ),
    ),
  );
  await page.goto(`${site}/`);
  await page.getByRole('link', {name: 'Try the demo'}).click();
}

export const pressTryTheDemo = (page: Page, to = '/demo') => openFrom(page, SITE, to);
export const followLinkElsewhere = (page: Page) => openFrom(page, OTHER_SITE, '/demo');

export async function startDemo(page: Page, to?: string) {
  await pressTryTheDemo(page, to);
  await expect(page).toHaveURL('/');
  await expect(demoStrip(page)).toBeVisible();
}

export async function deleteDemo(page: Page) {
  const deleted = await page.request.delete(`${API_URL}/accounts/me`, {
    data: {},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(deleted.status()).toBe(204);
}
