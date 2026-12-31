import type {Page, Request} from '@playwright/test';
import type {
  Account,
  BankTransactionReviewCounts,
  NotificationPreferencesUpdate,
  NotificationSettings,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, loginForm, settingsDialog, test} from '../../fixtures';
import {
  EMPTY_REVIEW_COUNTS,
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  loseConnection,
  mockApi,
  rateLimited,
  stackSetting,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {installPrompts, offerInstall, reportInstalled} from '../../utils/install-offer';
import {boxOf} from '../../utils/layout';
import {
  ENDPOINT,
  KEYS,
  type PushStub,
  pushState,
  recordSubscriptionRequests,
  serveWithPushKey,
  setPushOnLoad,
  stubPush,
  withPushKey,
} from '../../utils/push-device';
import {clickSwitchRowCorner} from '../../utils/settings';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

function recordPreferenceSaves(page: Page) {
  const saves: unknown[] = [];
  page.on('request', (request) => {
    if (request.url() === `${API_URL}/notifications/preferences`)
      saves.push(request.postDataJSON());
  });
  return saves;
}

async function setBankAlerts(page: Page, bankConnections: boolean) {
  const response = await page.request.patch(`${API_URL}/notifications/preferences`, {
    data: {bankConnections} satisfies NotificationPreferencesUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
}

const offlineStatus = (page: Page) =>
  page.getByRole('status', {includeHidden: true}).filter({hasText: /^Offline/, visible: true});
const deviceGroup = (page: Page) =>
  page.getByRole('region', {name: 'Notifications on this device', exact: true});
const deviceNote = (page: Page) => deviceGroup(page).getByRole('status');
const deviceSwitch = (page: Page) =>
  deviceGroup(page).getByRole('switch', {name: 'Bank connections'});

async function expectDevice(page: Page, state: 'on' | 'off') {
  await expect(deviceSwitch(page)).toBeChecked({checked: state === 'on'});
  await expect(deviceSwitch(page)).toBeEnabled();
}

test.beforeEach(async ({freshAccount: _account}) => {});

test.describe('Notification settings', () => {
  test('allows notifications only from the button, registers this device and turns it off again', async ({
    page,
  }) => {
    await stubPush(page);
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expectDevice(page, 'off');
    expect((await pushState(page)).permissionRequests).toBe(0);

    await clickSwitchRowCorner(deviceSwitch(page));
    await expectDevice(page, 'on');
    const state = await pushState(page);
    expect(state.permissionRequests).toBe(1);
    expect(state.subscribeKeyLength).toBe(65);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await deviceSwitch(page).click();
    await expectDevice(page, 'off');
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests[requests.length - 1]).toEqual({method: 'DELETE', body: {endpoint: ENDPOINT}});
  });

  test('subscribes again without asking when the subscription is gone but notifications are allowed, unless this device was turned off', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted'});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);
    const put = {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}};

    await page.goto('/settings/notifications');
    await expectDevice(page, 'on');
    expect(requests).toEqual([put]);
    expect((await pushState(page)).permissionRequests).toBe(0);

    await deviceSwitch(page).click();
    await expectDevice(page, 'off');
    await expect.poll(() => requests.length).toBe(2);

    await page.reload();
    await expectDevice(page, 'off');
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests).toHaveLength(2);

    await deviceSwitch(page).click();
    await expectDevice(page, 'on');
    expect(requests).toEqual([put, {method: 'DELETE', body: {endpoint: ENDPOINT}}, put]);

    await page.reload();
    await expectDevice(page, 'on');
    await expect.poll(() => requests.length).toBe(4);
    expect(requests[3]).toEqual(put);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test("with the account's bank alerts off, a device stays off until its switch turns both on, and an alert choice that fails to save is put back, which gives way to the reason offline", async ({
    page,
    context,
  }) => {
    await setBankAlerts(page, false);
    await stubPush(page, {permission: 'granted'});
    await withPushKey(page);
    const saves = recordPreferenceSaves(page);
    await errorReply(page, `${API_URL}/notifications/preferences`, {
      body: {statusCode: 500, message: 'Internal server error'},
      times: 1,
    });
    const requests = await recordSubscriptionRequests(page);
    const put = {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}};

    await page.goto('/settings/notifications');
    await expectDevice(page, 'off');
    expect(requests).toEqual([]);

    await deviceSwitch(page).click();
    await expect(deviceGroup(page).getByRole('alert')).toHaveText(
      "Couldn't turn on notifications for this device. Try again.",
    );
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expectDevice(page, 'off');
    await context.setOffline(true);
    await expect(deviceSwitch(page)).toHaveAccessibleDescription('Offline · Connect to save');
    await expect(deviceGroup(page).getByRole('alert')).toHaveText('');
    await context.setOffline(false);

    await deviceSwitch(page).click();
    await expectDevice(page, 'on');
    expect(saves).toEqual([{bankConnections: true}, {bankConnections: true}]);
    expect(requests[0]).toEqual(put);

    await deviceSwitch(page).click();
    await expectDevice(page, 'off');
    expect((await pushState(page)).subscribed).toBe(false);
    expect(saves).toHaveLength(2);
  });

  test("turning the switch on turns the account's bank alerts on too, though Settings closes meanwhile", async ({
    page,
  }) => {
    await setBankAlerts(page, false);
    await stubPush(page, {permission: 'granted', holdSubscribe: true});
    await withPushKey(page);
    const saves = recordPreferenceSaves(page);
    await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await deviceSwitch(page).click();
    await expect.poll(async () => (await pushState(page)).held).toBe(1);
    await page.keyboard.press('Escape');
    await expect(settingsDialog(page).root).toBeHidden();
    await page.evaluate(() => (window as unknown as {__release: () => void}).__release());
    await expect.poll(() => saves).toEqual([{bankConnections: true}]);
    const settings = await page.request.get(`${API_URL}/notifications`);
    expect(((await settings.json()) as NotificationSettings).preferences.bankConnections).toBe(
      true,
    );
  });

  test('a browser that refuses to subscribe on its own shows no error and turning this device on still works', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted', subscribeRefusals: 1});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expect.poll(async () => (await pushState(page)).subscribeCalls).toBe(1);
    await expectDevice(page, 'off');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    expect(requests).toEqual([]);

    await deviceSwitch(page).click();
    await expectDevice(page, 'on');
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);
  });

  const subscriptions = `${API_URL}/notifications/subscriptions`;
  for (const {failure, failNext} of [
    {
      failure: 'the connection drops',
      failNext: (page: Page) =>
        loseConnection(page, subscriptions, {error: 'internetdisconnected', times: 1}),
    },
    {
      failure: 'the session has ended',
      failNext: (page: Page) =>
        errorReply(page, subscriptions, {
          status: 401,
          body: {statusCode: 401, message: 'Unauthorized'},
          times: 1,
        }),
    },
    {
      failure: 'Wisp is rate limited',
      failNext: (page: Page) =>
        rateLimited(page, subscriptions, {
          body: {statusCode: 429, message: 'Too many requests'},
          times: 1,
        }),
    },
  ]) {
    test(`when ${failure} while registering this device, nothing is shown and the device stays off`, async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);
      const requests = await recordSubscriptionRequests(page);
      let failed = false;
      page.on('request', (request) => {
        if (request.url() === subscriptions) failed = true;
      });
      await failNext(page);

      await page.goto('/settings/notifications');
      await expect.poll(() => failed).toBe(true);
      await expectDevice(page, 'off');
      expect((await pushState(page)).subscribed).toBe(false);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect(requests).toEqual([]);

      await setPushOnLoad(page, {subscribed: true});
      failed = false;
      await failNext(page);
      const isRegistration = (request: Request) =>
        request.url().endsWith('/notifications/subscriptions');
      const failedRegistration = Promise.race([
        page.waitForEvent('requestfailed', isRegistration),
        page.waitForEvent('requestfinished', isRegistration),
      ]);
      await page.reload();
      await failedRegistration;
      expect(failed).toBe(true);
      await expect(deviceSwitch(page)).toBeVisible();
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect(requests).toEqual([]);

      await page.reload();
      await expect
        .poll(() => requests)
        .toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);
    });
  }

  test('a device subscribed again while Wisp is offline sends nothing, shows no error and stays off', async ({
    page,
    context,
  }) => {
    await stubPush(page, {permission: 'granted', holdSubscribe: true});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expect.poll(async () => (await pushState(page)).subscribeCalls).toBe(1);
    await expect(deviceSwitch(page)).toBeVisible();
    // Playwright: answers mocked routes while the context is offline.
    await loseConnection(page, `${API_URL}/**`, {
      error: 'internetdisconnected',
      when: (request) => !request.url().endsWith('/notifications/subscriptions'),
    });
    await context.setOffline(true);
    await expect(offlineStatus(page)).toBeVisible();
    await page.evaluate(() => (window as unknown as {__release: () => void}).__release());
    await expect.poll(async () => (await pushState(page)).subscribeKeyLength).toBe(65);
    await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
    await expect(deviceSwitch(page)).not.toBeChecked();
    await expect(deviceSwitch(page)).toBeDisabled();
    await expect(deviceSwitch(page)).toHaveAccessibleDescription('Offline · Connect to save');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    expect(requests).toEqual([]);
  });

  for (const {step, hold, subscribeCalls} of [
    {step: 'waits for the service worker', hold: 'holdReady', subscribeCalls: 0},
    {step: 'is subscribing', hold: 'holdSubscribe', subscribeCalls: 1},
  ] as const) {
    test(`logging out while this device ${step} to get alerts again registers nothing and leaves it unsubscribed`, async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await stackSetting(page, `${API_URL}/notifications`, serveWithPushKey);
      const releaseRead = await holdRequests(page, `${API_URL}/notifications`, {times: 1});
      const requests = await recordSubscriptionRequests(page);
      const releaseLogout = await holdRequests(page, `${API_URL}/auth/logout`);

      try {
        await page.goto('/settings/notifications');
        await expect.poll(() => releaseRead.held.length).toBe(1);
        await expect(
          settingsDialog(page).root.getByRole('heading', {name: 'Notifications', exact: true}),
        ).toBeVisible();
        await page.evaluate((hold) => {
          (window as unknown as {__push: PushStub}).__push[hold] = true;
        }, hold);
        releaseRead();
        await expect.poll(async () => (await pushState(page)).held).toBe(1);

        await settingsDialog(page).logOutButton.click();
        await expect.poll(() => releaseLogout.held.length).toBe(1);
        await page.evaluate((hold) => {
          const push = window as unknown as {__push: PushStub; __release: () => void};
          push.__push[hold] = false;
          push.__release();
        }, hold);
        await expect.poll(async () => (await pushState(page)).held).toBe(0);
        releaseLogout();
        await expect(page).toHaveURL(LOGIN_PAGE);

        const state = await pushState(page);
        expect(state.subscribeCalls).toBe(subscribeCalls);
        expect(state.subscribed).toBe(false);
        expect(requests).toEqual([]);
      } finally {
        releaseRead();
        releaseLogout();
      }
    });
  }

  for (const width of [320, 1440])
    test(`at ${width}px, Emails keeps its place while the bank alert settings load, once they are in, when they cannot be loaded, and without notifications on the server`, async ({
      page,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 844});
      await stubPush(page);
      const emails = page.getByRole('heading', {name: 'Emails', exact: true});
      await page.goto('/settings/notifications');
      await expect(deviceNote(page)).toHaveText("Notifications aren't available yet.");
      const place = await boxOf(emails);

      await withPushKey(page);
      const release = await holdRequests(page, `${API_URL}/notifications`);
      try {
        await page.reload();
        await expect(deviceGroup(page)).toContainText('Bank connections');
        expect(await boxOf(emails), 'loading').toEqual(place);
      } finally {
        release();
      }
      await expect(deviceSwitch(page)).toBeEnabled();
      expect(await boxOf(emails), 'loaded').toEqual(place);

      await errorReply(page, `${API_URL}/notifications`);
      await page.reload();
      await expect(deviceGroup(page).getByRole('alert')).toContainText(
        "Couldn't load notification settings",
        {timeout: 15_000},
      );
      expect(await boxOf(emails), 'failed').toEqual(place);
    });

  test('says how to unblock notifications when permission is refused', async ({page}) => {
    await stubPush(page, {answer: 'denied'});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await deviceSwitch(page).click();

    await expect(deviceNote(page)).toHaveText(
      'Notifications are blocked. Allow them in your browser or device settings, then reopen this page.',
    );
    await expect(deviceSwitch(page)).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test('reports settings that cannot load, and Try again loads them', async ({page}) => {
    await stubPush(page);
    let fail = true;
    await stackSetting(page, `${API_URL}/notifications`, serveWithPushKey);
    await errorReply(page, `${API_URL}/notifications`, {
      body: {statusCode: 500, message: 'Internal server error'},
      when: () => fail,
    });

    test.setTimeout(30000);
    await page.goto('/settings/notifications');
    await expect(deviceGroup(page).getByRole('alert')).toContainText(
      "Couldn't load notification settings",
      {timeout: 15000},
    );
    fail = false;
    await settingsDialog(page).root.getByRole('button', {name: 'Try again'}).click();
    await expect(deviceSwitch(page)).toBeEnabled();
  });

  test("Preferences opens the browser's install prompt where it offers one", async ({page}) => {
    await stubPush(page);
    await withPushKey(page);
    await offerInstall(page);

    await page.goto('/settings/preferences');
    const install = settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'});
    await install.click();
    await expect.poll(() => installPrompts(page)).toEqual(['prompt']);
    // Chrome: its install prompt opens once per event.
    await expect(install).toHaveCount(0);
  });

  test("says when notifications aren't available", async ({page}) => {
    await stubPush(page);

    await page.goto('/settings/notifications');

    await expect(deviceNote(page)).toHaveText("Notifications aren't available yet.");
    await expect(deviceSwitch(page)).toHaveCount(0);
  });

  test('offers import reminders but no notifications to an account without bank sync', async ({
    page,
  }) => {
    await stubPush(page);
    await stackSetting(
      page,
      `${API_URL}/accounts/me`,
      async (route) => {
        const response = await route.fetch();
        const account = (await response.json()) as Account;
        await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
      },
      {method: 'GET'},
    );
    await withPushKey(page);

    await page.goto('/settings/notifications');

    await expect(page.getByRole('region', {name: 'Emails'})).toContainText(
      'After you add a statement, you can turn on a reminder for its account here.',
    );
    await expect(deviceGroup(page)).toHaveCount(0);
  });

  test.describe('on an iPhone before iOS 16.4', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
    });

    test('explains what to do instead of offering the switch, and subscribes nothing on its own', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);
      const requests = await recordSubscriptionRequests(page);

      await page.goto('/settings/notifications');

      await expect(deviceNote(page)).toHaveText(
        'Notifications need iOS 16.4 or later. Update this device to turn them on.',
      );
      await expect(deviceSwitch(page)).toHaveCount(0);
      expect((await pushState(page)).subscribeCalls).toBe(0);
      expect(requests).toEqual([]);

      await page.goto('/settings/preferences');
      await expect(
        settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'}),
      ).toBeVisible();
    });

    test("Preferences's Home Screen steps say that only Safari can add Wisp", async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);

      await page.goto('/settings/preferences');
      await settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'}).click();

      await expect(page.getByRole('dialog', {name: 'Add Wisp to your home screen'})).toContainText(
        'On this iOS version, only Safari can do this.',
      );
    });
  });

  for (const {tab, userAgent, firstStep} of [
    {
      tab: 'an iPhone browser tab',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      firstStep: '1Tap Share in the toolbar.',
    },
    {
      tab: 'an Android browser tab',
      userAgent:
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
      firstStep: "1Open the browser's menu .",
    },
  ]) {
    test.describe(`on ${tab}`, () => {
      test.use({userAgent});

      test('offers installing in place of the switch, opens the Home Screen steps, and subscribes nothing on its own', async ({
        page,
      }) => {
        await stubPush(page, {permission: 'granted'});
        await withPushKey(page);
        const requests = await recordSubscriptionRequests(page);

        await page.goto('/settings/notifications');
        await expect(deviceSwitch(page)).toHaveCount(0);
        await deviceGroup(page)
          .getByRole('button', {name: /^Add Wisp to your home screen to get notifications/})
          .click();
        const steps = page.getByRole('dialog', {name: 'Add Wisp to your home screen'});
        await expect(steps.getByRole('listitem').first()).toHaveText(firstStep);
        expect((await pushState(page)).subscribeCalls).toBe(0);
        expect(requests).toEqual([]);
      });
    });
  }

  test.describe('installing from Chrome on Android', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
    });

    test("accepting the browser's dialog says to open Wisp from the home screen", async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);
      await offerInstall(page);

      await page.goto('/settings/notifications');
      await deviceGroup(page)
        .getByRole('button', {name: /^Add Wisp to your home screen to get notifications/})
        .click();

      await expect(deviceNote(page)).toHaveText(
        'Open Wisp from your home screen to turn on notifications.',
      );
      expect(await installPrompts(page)).toEqual(['prompt']);
      expect((await pushState(page)).subscribeCalls).toBe(0);
    });
  });

  for (const {browser, userAgent} of [
    {
      browser: 'Firefox',
      userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
    },
    {
      browser: 'Samsung Internet',
      userAgent:
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
    },
  ]) {
    test.describe(`in ${browser} on Android`, () => {
      test.use({userAgent});

      test('points to Chrome, also once the browser reports an install', async ({page}) => {
        await stubPush(page, {permission: 'granted'});
        await withPushKey(page);
        const requests = await recordSubscriptionRequests(page);
        const inChrome =
          'Notifications need Wisp installed with Chrome. Open Wisp in Chrome, log in there and install it.';

        await page.goto('/settings/notifications');
        await expect(deviceNote(page)).toHaveText(inChrome);
        await expect(deviceSwitch(page)).toHaveCount(0);

        await reportInstalled(page);
        await nextFrames(page);
        await expect(deviceNote(page)).toHaveText(inChrome);
        expect((await pushState(page)).subscribeCalls).toBe(0);
        expect(requests).toEqual([]);

        await page.goto('/settings/preferences');
        await expect(
          settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'}),
        ).toBeVisible();
      });
    });
  }

  test('the app icon counts transactions to review, and logging out clears it and this device', async ({
    page,
    freshAccount,
  }) => {
    // apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
    await mockApi<BankTransactionReviewCounts>(page, `${API_URL}/bank-transactions/review-counts`, {
      ...EMPTY_REVIEW_COUNTS,
      needsReview: 2,
      categorizationFailed: 1,
      uncategorized: 2,
    });
    await stubPush(page, {permission: 'granted', subscribed: true});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expectDevice(page, 'on');
    await expect.poll(async () => (await pushState(page)).badges).toEqual([2]);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await settingsDialog(page).logOutButton.click();
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect.poll(async () => (await pushState(page)).badges.slice(-1)[0]).toBe(0);
    expect((await pushState(page)).subscribed).toBe(false);
    await expect(loginForm(page).submit).toBeVisible();
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests).toHaveLength(1);

    await setPushOnLoad(page, {subscribed: false});
    const login = await page.request.post(`${API_URL}/auth/login`, {
      data: {email: freshAccount.email, password: freshAccount.password},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(login.status()).toBe(200);
    await page.goto('/settings/notifications');
    await expectDevice(page, 'on');
    await expect
      .poll(() => requests)
      .toEqual([
        {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}},
        {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}},
      ]);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test('a subscribed device opened while Wisp is unreachable registers nothing and shows no error', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted', subscribed: true});
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);
    await page.goto('/settings/notifications');
    await expectDevice(page, 'on');
    await expect.poll(() => requests.length).toBe(1);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();

    await loseConnection(page, `${API_URL}/**`, {error: 'internetdisconnected'});
    const attempts: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/notifications/subscriptions')) attempts.push(request.method());
    });
    await page.reload();

    await expect(offlineStatus(page)).toBeVisible();
    await expect.poll(async () => (await pushState(page)).permission).toBe('granted');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    expect(attempts).toEqual([]);
  });

  test.describe('on a screen without the notification settings', () => {
    async function countSettingsReads(page: Page) {
      const reads = {count: 0};
      await stackSetting(page, `${API_URL}/notifications`, (route) => {
        reads.count++;
        return serveWithPushKey(route);
      });
      return reads;
    }

    test('a refused settings read restores nothing and shows nothing', async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      const reads = {count: 0};
      page.on('request', (request) => {
        if (request.url() === `${API_URL}/notifications`) reads.count++;
      });
      await rateLimited(page, `${API_URL}/notifications`, {
        body: {statusCode: 429, message: 'Too many requests'},
      });
      const refused = page.waitForResponse(`${API_URL}/notifications`);

      await page.goto('/settings/preferences');
      await refused;
      expect(reads.count).toBeGreaterThan(0);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect((await pushState(page)).subscribeCalls).toBe(0);
    });

    test('a failed registration does not read the settings again', async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page);
      const release = await holdRequests(page, `${API_URL}/notifications/subscriptions`, {
        then: (route) => fulfillError(route, 500),
      });

      let readsAtRegistration: number;
      try {
        await page.goto('/settings/preferences');
        await expect.poll(() => release.held.length).toBe(1);
        readsAtRegistration = (await pushState(page)).subscriptionReads;
      } finally {
        release();
      }
      await expect.poll(() => release.held.length).toBe(1);
      await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
      const readsToRemoveThenShowOff = 2;
      await expect
        .poll(async () => (await pushState(page)).subscriptionReads)
        .toBeGreaterThanOrEqual(readsAtRegistration + readsToRemoveThenShowOff);
      expect(reads.count).toBe(1);
      expect(release.held).toHaveLength(1);
    });

    test('after opening while Wisp is unreachable, reads the settings only once Wisp confirms the session', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page);
      await recordSubscriptionRequests(page);
      await page.goto('/settings/preferences');
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
        .not.toBeNull();
      await expect.poll(() => reads.count).toBe(1);

      const releaseSessionCheck = await holdRequests(page, `${API_URL}/accounts/me`, {
        serverFirst: true,
      });
      let unreachable = true;
      await loseConnection(page, `${API_URL}/**`, {
        error: 'internetdisconnected',
        when: () => unreachable,
      });
      await setPushOnLoad(page, {subscribed: false});
      reads.count = 0;
      await page.reload();
      await expect(offlineStatus(page)).toBeVisible();

      try {
        unreachable = false;
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(offlineStatus(page)).toBeHidden();
        await expect.poll(() => releaseSessionCheck.held.length).toBeGreaterThan(0);
        expect(reads.count).toBe(0);
      } finally {
        releaseSessionCheck();
      }
      await expect.poll(() => reads.count).toBe(1);
    });
  });
});
