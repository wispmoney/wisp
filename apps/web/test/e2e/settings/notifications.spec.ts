import type {Page, Request, Route} from '@playwright/test';
import type {
  Account,
  BankTransactionReviewCounts,
  NotificationPreferencesUpdate,
  NotificationSettings,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, loginForm, settingsDialog, test} from '../../fixtures';
import {EMPTY_REVIEW_COUNTS, mockApi} from '../../utils/api-mocks';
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

test.beforeEach(async ({freshAccount: _account}) => {});

/** Chrome's install event, as it fires shortly after the page loads. */
const offerInstall = (page: Page) =>
  page.addInitScript(() => {
    const prompts: string[] = [];
    (window as unknown as {installPrompts: string[]}).installPrompts = prompts;
    window.addEventListener('load', () => {
      const event = Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
        prompt: () => {
          prompts.push('prompt');
          return Promise.resolve();
        },
        userChoice: Promise.resolve({outcome: 'accepted'}),
      });
      window.dispatchEvent(event);
    });
  });

test.describe('Notification settings', () => {
  test('allows notifications only from the button, registers this device and turns it off again', async ({
    page,
  }) => {
    await stubPush(page);
    await withPushKey(page);
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expect(deviceSwitch(page)).not.toBeChecked();
    expect((await pushState(page)).permissionRequests).toBe(0);

    await clickSwitchRowCorner(deviceSwitch(page).locator('xpath=..'));
    await expect(deviceSwitch(page)).toBeChecked();
    const state = await pushState(page);
    expect(state.permissionRequests).toBe(1);
    // The server key decodes to an uncompressed P-256 point.
    expect(state.subscribeKeyLength).toBe(65);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).not.toBeChecked();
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
    await expect(deviceSwitch(page)).toBeChecked();
    expect(requests).toEqual([put]);
    expect((await pushState(page)).permissionRequests).toBe(0);

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).not.toBeChecked();
    await expect.poll(() => requests.length).toBe(2);

    await page.reload();
    await expect(deviceSwitch(page)).not.toBeChecked();
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests).toHaveLength(2);

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).toBeChecked();
    expect(requests).toEqual([put, {method: 'DELETE', body: {endpoint: ENDPOINT}}, put]);

    await page.reload();
    await expect(deviceSwitch(page)).toBeChecked();
    await expect.poll(() => requests.length).toBe(4);
    expect(requests[3]).toEqual(put);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test("with the account's bank alerts off, a device stays off until its switch turns both on, and an alert choice that fails to save is put back", async ({
    page,
  }) => {
    await setBankAlerts(page, false);
    await stubPush(page, {permission: 'granted'});
    await withPushKey(page);
    const saves = recordPreferenceSaves(page);
    let failedSave = false;
    await page.route(`${API_URL}/notifications/preferences`, (route) => {
      if (failedSave) return route.fallback();
      failedSave = true;
      return route.fulfill({status: 500, json: {message: 'Internal server error'}});
    });
    const requests = await recordSubscriptionRequests(page);
    const put = {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}};

    await page.goto('/settings/notifications');
    await expect(deviceSwitch(page)).not.toBeChecked();
    expect(requests).toEqual([]);

    await deviceSwitch(page).click();
    const failure = page.getByText("Couldn't turn on notifications for this device. Try again.");
    await expect(failure).toBeVisible();
    expect(await countAfterToasts(page, failure)).toBe(1);
    await expect(deviceSwitch(page)).not.toBeChecked();

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).toBeChecked();
    await expect(deviceSwitch(page)).toBeEnabled();
    expect(saves).toEqual([{bankConnections: true}, {bankConnections: true}]);
    expect(requests[0]).toEqual(put);

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).not.toBeChecked();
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
    await expect(deviceSwitch(page)).not.toBeChecked();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    expect(requests).toEqual([]);

    await deviceSwitch(page).click();
    await expect(deviceSwitch(page)).toBeChecked();
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);
  });

  for (const {failure, fail} of [
    {
      failure: 'the connection drops',
      fail: (route: Route) => route.abort('internetdisconnected'),
    },
    {
      failure: 'the session has ended',
      fail: (route: Route) => route.fulfill({status: 401, json: {message: 'Unauthorized'}}),
    },
    {
      failure: 'Wisp is rate limited',
      fail: (route: Route) => route.fulfill({status: 429, json: {message: 'Too many requests'}}),
    },
  ]) {
    test(`when ${failure} while registering this device, nothing is shown and the device stays off`, async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);
      const requests = await recordSubscriptionRequests(page);
      let failed = false;
      await page.route(`${API_URL}/notifications/subscriptions`, (route) => {
        if (failed) return route.fallback();
        failed = true;
        return fail(route);
      });

      await page.goto('/settings/notifications');
      await expect.poll(() => failed).toBe(true);
      await expect(deviceSwitch(page)).not.toBeChecked();
      expect((await pushState(page)).subscribed).toBe(false);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect(requests).toEqual([]);

      await setPushOnLoad(page, {subscribed: true});
      failed = false;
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
    // Playwright still answers mocked routes while the context is offline, so a reply already on its way would tell
    // Wisp it is reachable again. A real lost connection fails every request.
    await page.route(`${API_URL}/**`, (route) =>
      route.request().url().endsWith('/notifications/subscriptions')
        ? route.fallback()
        : route.abort('internetdisconnected'),
    );
    await context.setOffline(true);
    await expect(offlineStatus(page)).toBeVisible();
    await page.evaluate(() => (window as unknown as {__release: () => void}).__release());
    await expect.poll(async () => (await pushState(page)).subscribeKeyLength).toBe(65);
    await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
    await expect(deviceSwitch(page)).not.toBeChecked();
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
      const held: (() => void)[] = [];
      const holdUntilReleased = () => new Promise<void>((release) => held.push(release));
      let firstRead = true;
      await page.route(`${API_URL}/notifications`, async (route) => {
        if (firstRead) {
          firstRead = false;
          await holdUntilReleased();
        }
        return serveWithPushKey(route);
      });
      const requests = await recordSubscriptionRequests(page);
      await page.route(`${API_URL}/auth/logout`, async (route) => {
        await holdUntilReleased();
        return route.continue();
      });

      try {
        await page.goto('/settings/notifications');
        await expect.poll(() => held.length).toBe(1);
        await expect(
          settingsDialog(page).root.getByRole('heading', {name: 'Notifications', exact: true}),
        ).toBeVisible();
        await page.evaluate((hold) => {
          (window as unknown as {__push: PushStub}).__push[hold] = true;
        }, hold);
        held.shift()!();
        await expect.poll(async () => (await pushState(page)).held).toBe(1);

        await settingsDialog(page).logOutButton.click();
        await expect.poll(() => held.length).toBe(1);
        await page.evaluate((hold) => {
          const push = window as unknown as {__push: PushStub; __release: () => void};
          push.__push[hold] = false;
          push.__release();
        }, hold);
        await expect.poll(async () => (await pushState(page)).held).toBe(0);
        held.shift()?.();
        await expect(page).toHaveURL(/\/login/);

        const state = await pushState(page);
        expect(state.subscribeCalls).toBe(subscribeCalls);
        expect(state.subscribed).toBe(false);
        expect(requests).toEqual([]);
      } finally {
        for (const release of held) release();
      }
    });
  }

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
    await page.route(`${API_URL}/notifications`, (route) =>
      fail
        ? route.fulfill({status: 500, json: {message: 'Internal server error'}})
        : serveWithPushKey(route),
    );

    test.setTimeout(30000);
    await page.goto('/settings/notifications');
    await expect(
      page.getByRole('heading', {name: "Couldn't load notification settings"}),
    ).toBeVisible({timeout: 15000});
    fail = false;
    await settingsDialog(page).root.getByRole('button', {name: 'Try again'}).click();
    await expect(deviceSwitch(page)).toBeEnabled();
  });

  test("Appearance opens the browser's install prompt where it offers one", async ({page}) => {
    await stubPush(page);
    await withPushKey(page);
    await offerInstall(page);

    await page.goto('/settings/appearance');
    const install = settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'});
    await install.click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as {installPrompts: string[]}).installPrompts),
      )
      .toEqual(['prompt']);
    // Chrome's prompt opens once per event, so the row goes with it.
    await expect(install).toHaveCount(0);
  });

  test('says when this server sends no notifications', async ({page}) => {
    await stubPush(page);

    await page.goto('/settings/notifications');

    await expect(deviceNote(page)).toHaveText("This server isn't set up to send notifications.");
    await expect(deviceSwitch(page)).toHaveCount(0);
  });

  test('offers import reminders but no notifications to an account without bank sync', async ({
    page,
  }) => {
    await stubPush(page);
    // Bank sync is a plan setting the operator changes; the E2E server gives every new account bank sync.
    await page.route(`${API_URL}/accounts/me`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const account = (await response.json()) as Account;
      await route.fulfill({response, json: {...account, bankSyncEnabled: false} satisfies Account});
    });
    await withPushKey(page);

    await page.goto('/settings/notifications');

    await expect(page.getByRole('region', {name: 'Emails'})).toContainText(
      'After you import a statement, you can turn on a reminder for its account here.',
    );
    await expect(deviceGroup(page)).toHaveCount(0);
  });

  for (const {device, userAgent, status, install} of [
    {
      device: 'an iPhone before iOS 16.4',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
      status: 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
      install: true,
    },
    {
      device: 'an Android browser tab',
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
      status:
        'Install Wisp first. Open the browser menu, choose Install app, and open Wisp from your home screen.',
      install: false,
    },
  ]) {
    test.describe(`on ${device}`, () => {
      test.use({userAgent});

      test('explains what to do instead of offering the switch, and subscribes nothing on its own', async ({
        page,
      }) => {
        await stubPush(page, {permission: 'granted'});
        await withPushKey(page);
        const requests = await recordSubscriptionRequests(page);

        await page.goto('/settings/notifications');

        await expect(deviceNote(page)).toHaveText(status);
        await expect(deviceSwitch(page)).toHaveCount(0);
        expect((await pushState(page)).subscribeCalls).toBe(0);
        expect(requests).toEqual([]);

        await page.goto('/settings/appearance');
        const settingsRow = settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'});
        await expect(
          settingsDialog(page).root.getByRole('radiogroup', {name: 'Theme'}),
        ).toBeVisible();
        await expect(settingsRow).toHaveCount(install ? 1 : 0);
      });
    });
  }

  test.describe('on an iPhone before iOS 16.4', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
    });

    test("Appearance's Home Screen steps say that only Safari can add Wisp", async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);

      await page.goto('/settings/appearance');
      await settingsDialog(page).root.getByRole('button', {name: 'Install Wisp'}).click();

      await expect(page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'})).toContainText(
        'On this iOS version, only Safari can do this.',
      );
    });
  });

  test.describe('on an iPhone browser tab', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    });

    test('offers installing in place of the switch, opens the Home Screen steps, and subscribes nothing on its own', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await withPushKey(page);
      const requests = await recordSubscriptionRequests(page);

      await page.goto('/settings/notifications');
      await expect(deviceSwitch(page)).toHaveCount(0);
      await deviceGroup(page)
        .getByRole('button', {name: /^Install Wisp to get notifications/})
        .click();
      await expect(page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'})).toBeVisible();
      expect((await pushState(page)).subscribeCalls).toBe(0);
      expect(requests).toEqual([]);
    });
  });

  test('the app icon counts transactions to review, and logging out clears it and this device', async ({
    page,
    freshAccount,
  }) => {
    // Rows wait for the owner only after AI categorization, which the E2E server runs without.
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
    await expect(deviceSwitch(page)).toBeChecked();
    await expect.poll(async () => (await pushState(page)).badges).toEqual([2]);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await settingsDialog(page).logOutButton.click();
    await expect(page).toHaveURL(/\/login/);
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
    await expect(deviceSwitch(page)).toBeChecked();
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
    await expect(deviceSwitch(page)).toBeChecked();
    await expect.poll(() => requests.length).toBe(1);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();

    await page.route(`${API_URL}/**`, (route) => route.abort('internetdisconnected'));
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
    async function countSettingsReads(page: Page, answer: (route: Route) => Promise<void>) {
      const reads = {count: 0};
      await page.route(`${API_URL}/notifications`, (route) => {
        reads.count++;
        return answer(route);
      });
      return reads;
    }

    test('a refused settings read restores nothing and shows nothing', async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page, (route) =>
        route.fulfill({status: 429, json: {message: 'Too many requests'}}),
      );
      const refused = page.waitForResponse(`${API_URL}/notifications`);

      await page.goto('/settings/appearance');
      await refused;
      expect(reads.count).toBeGreaterThan(0);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect((await pushState(page)).subscribeCalls).toBe(0);
    });

    test('a failed registration does not read the settings again', async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page, (route) => serveWithPushKey(route));
      let registrations = 0;
      let readsAtRegistration = 0;
      await page.route(`${API_URL}/notifications/subscriptions`, async (route) => {
        registrations++;
        readsAtRegistration = (await pushState(page)).subscriptionReads;
        return route.fulfill({status: 500, json: {message: 'Internal server error'}});
      });

      await page.goto('/settings/appearance');
      await expect.poll(() => registrations).toBe(1);
      await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
      const readsToRemoveThenShowOff = 2;
      await expect
        .poll(async () => (await pushState(page)).subscriptionReads)
        .toBeGreaterThanOrEqual(readsAtRegistration + readsToRemoveThenShowOff);
      expect(reads.count).toBe(1);
      expect(registrations).toBe(1);
    });

    test('after opening while Wisp is unreachable, reads the settings only once Wisp confirms the session', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page, (route) => serveWithPushKey(route));
      await recordSubscriptionRequests(page);
      await page.goto('/settings/appearance');
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
        .not.toBeNull();
      await expect.poll(() => reads.count).toBe(1);

      let confirm = () => {};
      const confirmation = new Promise<void>((resolve) => (confirm = resolve));
      let sessionCheckHeld = false;
      await page.route(`${API_URL}/accounts/me`, async (route) => {
        const response = await route.fetch();
        sessionCheckHeld = true;
        await confirmation;
        return route.fulfill({response});
      });
      let unreachable = true;
      await page.route(`${API_URL}/**`, (route) =>
        unreachable ? route.abort('internetdisconnected') : route.fallback(),
      );
      await setPushOnLoad(page, {subscribed: false});
      reads.count = 0;
      await page.reload();
      await expect(offlineStatus(page)).toBeVisible();

      try {
        unreachable = false;
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(offlineStatus(page)).toBeHidden();
        await expect.poll(() => sessionCheckHeld).toBe(true);
        expect(reads.count).toBe(0);
      } finally {
        confirm();
      }
      await expect.poll(() => reads.count).toBe(1);
    });
  });
});
