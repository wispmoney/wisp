import type {Locator, Page, Route} from '@playwright/test';

import {API_URL, expect, home, loginForm, sidebar, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {addHistory} from '../../utils/app-shell';
import {
  MAIN_CODE,
  countRequests,
  openBeforeCode,
  openingFrame,
  saveAccountOnDevice,
  setTextSize,
  takesPlaceOf,
} from '../../utils/opening';
import {waitForOfflineShell} from '../../utils/saved-data';

const SESSION = `${API_URL}/accounts/me`;

const title = (page: Page, name: string) => page.getByRole('heading', {level: 1, name});
const tabs = (page: Page, name: string) => page.getByRole('tablist', {name});

const PAGES: {
  name: string;
  path: string;
  parts: (page: Page) => Record<string, Locator>;
}[] = [
  {
    name: 'Home',
    path: '/',
    parts: (page) => ({
      nav: sidebar(page).navigation,
      previous: home(page).previousPeriod,
      days: home(page).dayByDay,
    }),
  },
  {
    name: 'Transactions',
    path: '/transactions',
    parts: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Transactions'),
      filters: page.getByRole('button', {name: /^Filters/}),
    }),
  },
  {
    name: 'Trends',
    path: '/trends',
    parts: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Trends'),
      tablist: tabs(page, 'Show'),
    }),
  },
  {
    name: 'Upcoming',
    path: '/upcoming',
    parts: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Upcoming'),
      tablist: tabs(page, 'Kind'),
    }),
  },
  {
    name: 'Accounts',
    path: '/accounts',
    parts: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Accounts'),
      tablist: tabs(page, 'Balance range'),
    }),
  },
  ...['/settings', '/settings/security'].map((path) => ({
    name: path,
    path,
    parts: (page: Page) => ({
      title: page.getByRole('heading', {level: 1, name: /^(Settings|Security)$/}),
      back: page.getByRole('button', {name: /^(Home|Settings)$/}),
    }),
  })),
];

const VIEWS = [
  {name: 'a phone', width: 390, height: 844, textSize: '100%'},
  {name: 'a phone with larger text', width: 390, height: 844, textSize: '150%'},
  {name: 'a tablet', width: 820, height: 1100, textSize: '100%'},
  {name: 'a laptop', width: 1440, height: 900, textSize: '100%'},
];

test.describe('before the app code runs', () => {
  test.use({serviceWorkers: 'block'});

  for (const {name, textSize, ...viewport} of VIEWS)
    test(`each page draws its frame on ${name}, and the page takes the same places`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await setTextSize(page, textSize);
      await addHistory(page, bankData);
      await saveAccountOnDevice(page);
      await expect(home(page).dayByDay).toBeVisible();
      for (const {name: opened, path, parts} of PAGES)
        await test.step(opened, async () => {
          const checks = countRequests(page, SESSION);
          const release = await openBeforeCode(page, path);
          try {
            await expect.poll(checks).toBe(1);
            await expect(page.getByRole('navigation')).toHaveCount(0);
            await page.keyboard.press('Tab');
            expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

            const {frame, part} = openingFrame(page);
            const real = parts(page);
            const drawn = Object.fromEntries(Object.keys(real).map((one) => [one, part(one)]));
            const expectSamePlaces = await takesPlaceOf(drawn, real);
            release();
            await expect(frame).toHaveCount(0);
            await expectSamePlaces();
            expect(checks()).toBe(1);
          } finally {
            release();
          }
          await page.unroute(MAIN_CODE);
        });
    });

  test('without sizes kept from an earlier visit, Home’s frame draws Spending and Total balance with one account, and Home takes their places', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await addHistory(page, bankData);
    await saveAccountOnDevice(page);
    await expect(home(page).dayByDay).toBeVisible();
    const {frame} = openingFrame(page);
    const rows = frame.locator('[data-page] [data-bone-row]').filter({visible: true});
    const kept = await openBeforeCode(page, '/');
    try {
      expect(await rows.count()).toBeGreaterThan(1);
    } finally {
      kept();
    }
    await expect(frame).toHaveCount(0);
    await page.unroute(MAIN_CODE);
    await page.addInitScript(() => localStorage.removeItem('wisp-known-sizes'));
    const release = await openBeforeCode(page, '/');
    try {
      await expect(rows).toHaveCount(1);
      const expectSamePlaces = await takesPlaceOf(
        {previous: openingFrame(page).part('previous'), days: openingFrame(page).part('days')},
        {previous: home(page).previousPeriod, days: home(page).dayByDay},
      );
      release();
      await expect(frame).toHaveCount(0);
      await expectSamePlaces();
    } finally {
      release();
    }
  });

  test('a person whose session has ended sees the login page once the check answers', async ({
    page,
    freshAccount: _account,
  }) => {
    await saveAccountOnDevice(page);
    await page.context().clearCookies();
    const answer = await holdRequests(page, SESSION, {serverFirst: true});
    const release = await openBeforeCode(page, '/transactions');
    const {frame, part} = openingFrame(page);
    try {
      await expect(part('nav')).toBeVisible();
    } finally {
      release();
      answer();
    }
    await expect(loginForm(page).submit).toBeVisible();
    await expect(frame).toHaveCount(0);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  });

  test('a session check sent before another tab changed the account is not used', async ({
    page,
    freshAccount: _account,
  }) => {
    await saveAccountOnDevice(page);
    const checked = page.waitForResponse(SESSION);
    const release = await openBeforeCode(page, '/');
    const checks = countRequests(page, SESSION);
    try {
      await checked;
      await page.evaluate(() => localStorage.setItem('wisp-logout-signal', 'changed-elsewhere'));
    } finally {
      release();
    }
    await expect.poll(checks).toBe(1);
    await expect(sidebar(page).navigation).toBeVisible();
  });

  for (const {name, textSize, ...viewport} of VIEWS)
    test(`a visitor sees a frame of the page they get on ${name}`, async ({page}) => {
      await page.setViewportSize(viewport);
      await setTextSize(page, textSize);
      const heading = page.getByRole('heading', {level: 1});
      const field = page.locator('[data-field]').first();
      for (const [path, parts] of Object.entries<Record<string, Locator>>({
        '/transactions': {title: heading, field},
        '/signup': {title: heading, field},
        '/reset-password': {title: heading},
        '/help': {title: heading},
      }))
        await test.step(path, async () => {
          const release = await openBeforeCode(page, path);
          const {frame, part} = openingFrame(page);
          try {
            await expect(part('nav')).toHaveCount(0);
            const drawn = Object.fromEntries(Object.keys(parts).map((one) => [one, part(one)]));
            const expectSamePlaces = await takesPlaceOf(drawn, parts);
            release();
            await expect(frame).toHaveCount(0);
            await expectSamePlaces();
          } finally {
            release();
          }
          await page.unroute(MAIN_CODE);
        });
    });

  for (const [how, answer] of [
    ['fails to load', (route: Route) => route.abort()],
    [
      'breaks',
      (route: Route) =>
        route.fulfill({contentType: 'text/javascript', body: 'throw new Error("Broken");'}),
    ],
  ] as const)
    test(`the frame goes when the app code ${how}`, async ({page, freshAccount: _account}) => {
      await saveAccountOnDevice(page);
      const finish = await holdRequests(page, MAIN_CODE, {then: answer});
      await page.goto('/', {waitUntil: 'commit'});
      const {frame} = openingFrame(page);
      try {
        await expect(frame).toBeVisible();
      } finally {
        finish();
      }
      await expect(frame).toHaveCount(0);
    });
});

test('the saved app draws the frame offline', async ({page, context, freshAccount: _account}) => {
  await saveAccountOnDevice(page);
  await waitForOfflineShell(page);
  await page.addInitScript(() => {
    new MutationObserver((_changes, watch) => {
      if (!document.querySelector('#opening [data-part=nav]')) return;
      watch.disconnect();
      document.documentElement.dataset.sawFrame = '';
    }).observe(document, {childList: true, subtree: true});
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('html[data-saw-frame]')).toBeAttached();
  await expect(sidebar(page).navigation).toBeVisible();
  await expect(openingFrame(page).frame).toHaveCount(0);
});
