import type {Locator, Page, Route} from '@playwright/test';
import type {ScopedRecurringSeriesLists} from '@wisp/contracts';

import {dueBill} from '../../data/due-bill.data';
import {recurringLists} from '../../data/recurring.data';
import {API_URL, expect, home, loginForm, sidebar, test} from '../../fixtures';
import {holdRequests, mockApi} from '../../utils/api-mocks';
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
import {calendarDay} from '../../utils/upcoming';

const SESSION = `${API_URL}/accounts/me`;
const REPORTING_CURRENCY = `${API_URL}/reporting-currency`;

const DUE = '2026-11-20';

const title = (page: Page, name: string) => page.getByRole('heading', {level: 1, name});
const tabs = (page: Page, name: string) => page.getByRole('tablist', {name});

const groupHeading = (page: Page) => page.locator('[data-group-heading]').first();
const chart = (page: Page) => page.locator('[data-chart-axis]').first();

type Parts = Record<string, Locator>;

const PAGES: {
  name: string;
  path: string;
  controls: (page: Page) => Parts;
  figures: (page: Page) => Parts;
}[] = [
  {
    name: 'Home',
    path: '/',
    controls: (page) => ({
      nav: sidebar(page).navigation,
      previous: page.getByRole('button', {name: /^Previous /}),
    }),
    figures: (page) => ({'chart-axis': chart(page), days: home(page).dayByDay}),
  },
  {
    name: 'Transactions',
    path: '/transactions',
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Transactions'),
      field: page.locator('[data-field]').first(),
      filters: page.getByRole('button', {name: /^Filters/}),
    }),
    figures: (page) => ({'group-heading': groupHeading(page)}),
  },
  {
    name: 'Trends',
    path: '/trends',
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Trends'),
      tablist: tabs(page, 'Show'),
    }),
    figures: (page) => ({
      'chart-axis': chart(page),
      days: page.getByRole('button', {name: 'Day by day'}),
    }),
  },
  {
    name: 'Upcoming',
    path: '/upcoming',
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Upcoming'),
      tablist: tabs(page, 'Kind'),
    }),
    figures: (page) => ({
      calendar: page.locator('[role=group][aria-label="Payment days"]'),
      'group-heading': groupHeading(page),
    }),
  },
  {
    name: 'Accounts',
    path: '/accounts',
    controls: (page) => ({
      nav: sidebar(page).navigation,
      title: title(page, 'Accounts'),
      tablist: tabs(page, 'Balance range'),
    }),
    figures: (page) => ({
      'chart-axis': chart(page),
      days: page.getByRole('button', {name: 'Month by month'}),
      'group-heading': groupHeading(page),
      'bone-row': page.getByRole('main').getByRole('listitem').first(),
    }),
  },
  {
    name: 'Transactions with a search',
    path: '/transactions?search=example',
    controls: (page) => ({nav: sidebar(page).navigation}),
    figures: () => ({}),
  },
  ...['/settings', '/settings/security'].map((path) => ({
    name: path,
    path,
    controls: (page: Page) => ({
      title: page.getByRole('heading', {level: 1, name: /^(Settings|Security)$/}),
      back: page.getByRole('button', {name: /^(Home|Settings)$/}),
    }),
    figures: () => ({}),
  })),
];

const SIZES = [
  {name: 'a small phone', width: 320, height: 640},
  {name: 'a phone', width: 390, height: 844},
  {name: 'a tablet', width: 820, height: 1100},
  {name: 'a laptop', width: 1440, height: 900},
];
const VIEWS = SIZES.flatMap((size) => [
  {...size, textSize: '100%'},
  {...size, name: `${size.name} with larger text`, textSize: '150%'},
]);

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
      const bill = dueBill(1, 'Example Phone', DUE);
      await mockApi<ScopedRecurringSeriesLists>(
        page,
        '**/recurring-series?**',
        recurringLists([{...bill, thisMonth: bill.nextMonth}], [], DUE.slice(0, 7)),
      );
      await page.goto('/upcoming');
      await expect(calendarDay(page, DUE)).toBeEnabled();
      for (const {name: opened, path, controls, figures} of PAGES)
        await test.step(opened, async () => {
          const checks = countRequests(page, SESSION);
          const answer = await holdRequests(page, REPORTING_CURRENCY);
          const release = await openBeforeCode(page, path);
          try {
            await expect.poll(checks).toBe(1);
            await expect(page.getByRole('navigation')).toHaveCount(0);
            await page.keyboard.press('Tab');
            expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

            const {frame, part} = openingFrame(page);
            const real = {...controls(page), ...figures(page)};
            const drawn = Object.fromEntries(Object.keys(real).map((one) => [one, part(one)]));
            const expectSamePlaces = await takesPlaceOf(drawn, real);
            const marked = await part('nav').locator('[aria-current=page]').allTextContents();
            release();
            await expect(frame).toHaveCount(0);
            await expect(sidebar(page).navigation.locator('[aria-current=page]')).toContainText(
              marked,
            );
            await expectSamePlaces(Object.keys(controls(page)));
            answer();
            await expectSamePlaces();
            expect(checks()).toBe(1);
          } finally {
            release();
            answer();
          }
          await page.unroute(MAIN_CODE);
          await page.unroute(REPORTING_CURRENCY);
        });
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
