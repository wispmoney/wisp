import type {Page, Request, Route} from '@playwright/test';
import type {NotificationSettings} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {EMPTY_REVIEW_COUNTS, mockJson} from '../../utils/api-mocks';
import {clickSwitchRowCorner, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

// A throwaway VAPID public key; the browser's push service is replaced below.
const PUBLIC_KEY =
  'BE9REd2wuwnXNoYqo5snAjISJAwtTxv9Y3vH7d8WU9xUcmm7iivjJ6eypA8yRl59qfLWC9mWQIg-cgrpoaiq2zA';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/example-device';
const KEYS = {p256dh: 'BExampleP256dhKey', auth: 'ExampleAuthKey'};
const account = createAccount({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Alex Example',
  email: 'alex@example.com',
});
const settings = (overrides: Partial<NotificationSettings> = {}): NotificationSettings => ({
  publicKey: PUBLIC_KEY,
  preferences: {bankConnections: true},
  ...overrides,
});

type PushStub = {
  permission: NotificationPermission;
  answer: NotificationPermission;
  permissionRequests: number;
  subscribed: boolean;
  /** How many subscribe calls fail first, as iPhone and iPad may fail one that no click started. */
  subscribeRefusals: number;
  /** Subscribe calls wait until `window.__release()` releases the oldest waiting call. */
  holdSubscribe: boolean;
  /** Waiting for `navigator.serviceWorker.ready` waits the same way. */
  holdReady: boolean;
  held: number;
  subscribeCalls: number;
  subscribeKeyLength: number | null;
  badges: number[];
};

/**
 * Replaces the browser's notification permission, push manager and app badge, so the flow runs the same in every
 * browser without a push service.
 */
async function stubPush(page: Page, initial: Partial<PushStub> = {}) {
  await page.addInitScript(
    ({initial, endpoint, keys}) => {
      const state: PushStub = {
        permission: 'default',
        answer: 'granted',
        permissionRequests: 0,
        subscribed: false,
        subscribeRefusals: 0,
        holdSubscribe: false,
        holdReady: false,
        held: 0,
        subscribeCalls: 0,
        subscribeKeyLength: null,
        badges: [],
        ...initial,
        ...(JSON.parse(sessionStorage.getItem('push-stub') ?? '{}') as Partial<PushStub>),
      };
      const waiting: (() => void)[] = [];
      const hold = () => {
        state.held++;
        return new Promise<void>((release) => waiting.push(release));
      };
      Object.assign(window, {
        __push: state,
        __release: () => {
          state.held--;
          waiting.shift()?.();
        },
      });
      const subscription = {
        endpoint,
        toJSON: () => ({endpoint, keys}),
        unsubscribe: () => {
          state.subscribed = false;
          return Promise.resolve(true);
        },
      };
      const pushManager = {
        getSubscription: () => Promise.resolve(state.subscribed ? subscription : null),
        subscribe: async ({applicationServerKey}: {applicationServerKey: Uint8Array}) => {
          state.subscribeCalls++;
          if (state.holdSubscribe) await hold();
          if (state.subscribeRefusals > 0) {
            state.subscribeRefusals--;
            throw new DOMException('Subscribing needs a click.', 'NotAllowedError');
          }
          state.subscribeKeyLength = applicationServerKey.length;
          state.subscribed = true;
          return subscription;
        },
      };
      const registration = {pushManager};
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          get ready() {
            return state.holdReady
              ? hold().then(() => registration)
              : Promise.resolve(registration);
          },
          getRegistration: () => Promise.resolve(registration),
          register: () => Promise.resolve(registration),
          controller: null,
          addEventListener: () => undefined,
        },
      });
      class FakeNotification {
        static get permission() {
          return state.permission;
        }
        static requestPermission() {
          state.permissionRequests++;
          state.permission = state.answer;
          return Promise.resolve(state.permission);
        }
      }
      Object.assign(window, {Notification: FakeNotification, PushManager: class {}});
      Object.assign(navigator, {
        setAppBadge: (count: number) => Promise.resolve(void state.badges.push(count)),
        clearAppBadge: () => Promise.resolve(void state.badges.push(0)),
      });
    },
    {initial, endpoint: ENDPOINT, keys: KEYS},
  );
}

const setPushOnLoad = (page: Page, values: Partial<PushStub>) =>
  page.evaluate((values) => sessionStorage.setItem('push-stub', JSON.stringify(values)), values);

const pushState = (page: Page) =>
  page.evaluate(() => (window as unknown as {__push: PushStub}).__push);

async function recordSubscriptionRequests(page: Page) {
  const requests: {method: string; body: unknown}[] = [];
  await page.route(`${API_URL}/notifications/subscriptions`, (route) => {
    const request: Request = route.request();
    requests.push({method: request.method(), body: request.postDataJSON()});
    return route.fulfill({status: 204});
  });
  return requests;
}

/** Toasts disappear on their own, so this records every one shown on later page loads. */
async function recordToasts(page: Page) {
  await page.addInitScript(() => {
    const toasts: string[] = [];
    Object.assign(window, {__toasts: toasts});
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('[data-sonner-toast]')) {
        if (!toasts.includes(toast.textContent ?? '')) toasts.push(toast.textContent ?? '');
      }
    }).observe(document, {childList: true, subtree: true});
  });
  return () => page.evaluate(() => (window as unknown as {__toasts: string[]}).__toasts);
}

const deviceRow = (page: Page) =>
  page.getByRole('region', {name: 'This device', exact: true}).getByRole('status');
const deviceSwitch = (page: Page) =>
  page
    .getByRole('region', {name: 'This device', exact: true})
    .getByRole('switch', {name: /^Notifications/});

test.use({storageState: {cookies: [], origins: []}});

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
  // Log out sits in Security, beside the session list.
  await page.route('**/auth/sessions', (route) => route.fulfill({json: []}));
});

/** Chrome's install event, as it fires shortly after the page loads; `prompt` records that it was opened. */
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
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('Off for this device');
    expect((await pushState(page)).permissionRequests).toBe(0);

    await clickSwitchRowCorner(
      page
        .getByRole('region', {name: 'This device', exact: true})
        .getByTestId('device-notifications-row'),
    );
    await expect(deviceRow(page)).toHaveText('On for this device');
    const state = await pushState(page);
    expect(state.permissionRequests).toBe(1);
    // The server key decodes to an uncompressed P-256 point.
    expect(state.subscribeKeyLength).toBe(65);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await deviceSwitch(page).click();
    await expect(deviceRow(page)).toHaveText('Off for this device');
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests[requests.length - 1]).toEqual({method: 'DELETE', body: {endpoint: ENDPOINT}});
  });

  test('subscribes again without asking when the subscription is gone but notifications are allowed, unless this device was turned off', async ({
    page,
  }) => {
    // Each page load starts with no subscription, as after clearing site data; localStorage survives reloads here.
    await stubPush(page, {permission: 'granted'});
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);
    const put = {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}};

    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('On for this device');
    expect(requests).toEqual([put]);
    expect((await pushState(page)).permissionRequests).toBe(0);

    await deviceSwitch(page).click();
    await expect(deviceRow(page)).toHaveText('Off for this device');
    await expect.poll(() => requests.length).toBe(2);

    await page.reload();
    await expect(deviceRow(page)).toHaveText('Off for this device');
    await page.waitForTimeout(1000);
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests).toHaveLength(2);

    await deviceSwitch(page).click();
    await expect(deviceRow(page)).toHaveText('On for this device');
    expect(requests).toEqual([put, {method: 'DELETE', body: {endpoint: ENDPOINT}}, put]);

    await page.reload();
    await expect(deviceRow(page)).toHaveText('On for this device');
    await expect.poll(() => requests.length).toBe(4);
    expect(requests[3]).toEqual(put);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test('with bank alerts off, a device without a subscription stays off until they are turned on', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted'});
    let bankConnections = false;
    await page.route(`${API_URL}/notifications`, (route) =>
      route.fulfill({json: settings({preferences: {bankConnections}})}),
    );
    await page.route(`${API_URL}/notifications/preferences`, (route) => {
      bankConnections = true;
      return route.fulfill({json: settings({preferences: {bankConnections}})});
    });
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('Off for this device');
    await page.waitForTimeout(1000);
    expect(requests).toEqual([]);

    await page.getByRole('switch', {name: /^Bank connections/}).click();
    await expect(deviceRow(page)).toHaveText('On for this device');
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test('a browser that refuses to subscribe on its own shows no error and turning this device on still works', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted', subscribeRefusals: 1});
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);
    const toasts = await recordToasts(page);

    await page.goto('/settings/notifications');
    await expect.poll(async () => (await pushState(page)).subscribeCalls).toBe(1);
    await expect(deviceRow(page)).toHaveText('Off for this device');
    expect(await toasts()).toEqual([]);
    expect(requests).toEqual([]);

    await deviceSwitch(page).click();
    await expect(deviceRow(page)).toHaveText('On for this device');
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
      await mockJson(page, `${API_URL}/notifications`, settings());
      const requests = await recordSubscriptionRequests(page);
      const toasts = await recordToasts(page);
      let failed = false;
      await page.route(`${API_URL}/notifications/subscriptions`, (route) => {
        if (failed) return route.fallback();
        failed = true;
        return fail(route);
      });

      await page.goto('/settings/notifications');
      await expect.poll(() => failed).toBe(true);
      await expect(deviceRow(page)).toHaveText('Off for this device');
      expect((await pushState(page)).subscribed).toBe(false);
      expect(await toasts()).toEqual([]);
      expect(requests).toEqual([]);

      // A subscription the browser kept fails to register the same quiet way when Wisp opens, then succeeds.
      await setPushOnLoad(page, {subscribed: true});
      failed = false;
      await page.reload();
      await expect.poll(() => failed).toBe(true);
      await page.waitForTimeout(500);
      expect(await toasts()).toEqual([]);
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
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);
    const toasts = await recordToasts(page);

    await page.goto('/settings/notifications');
    await expect.poll(async () => (await pushState(page)).subscribeCalls).toBe(1);
    // Tests run without the offline shell, which in production keeps the section's code for when the connection drops.
    await expect(deviceRow(page)).toBeVisible();
    // Playwright still answers mocked routes while the context is offline, so a reply already on its way would tell
    // Wisp it is reachable again. A real lost connection fails every request.
    await page.route(`${API_URL}/**`, (route) =>
      route.request().url().endsWith('/notifications/subscriptions')
        ? route.fallback()
        : route.abort('internetdisconnected'),
    );
    await context.setOffline(true);
    await expect(page.locator('[role="status"]:visible', {hasText: /^Offline/})).toBeVisible();
    await page.evaluate(() => (window as unknown as {__release: () => void}).__release());
    await expect.poll(async () => (await pushState(page)).subscribeKeyLength).toBe(65);
    await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
    await expect(deviceRow(page)).toHaveText('Off for this device');
    expect(await toasts()).toEqual([]);
    expect(requests).toEqual([]);
  });

  for (const {step, hold, subscribeCalls} of [
    {step: 'waits for the service worker', hold: 'holdReady', subscribeCalls: 0},
    {step: 'is subscribing', hold: 'holdSubscribe', subscribeCalls: 1},
  ] as const) {
    for (const interruption of ['logging out', 'turning bank alerts off'] as const) {
      test(`${interruption} while this device ${step} to get alerts again registers nothing and leaves it unsubscribed`, async ({
        page,
      }) => {
        await stubPush(page, {permission: 'granted'});
        const held: (() => void)[] = [];
        const holdUntilReleased = () => new Promise<void>((release) => held.push(release));
        // Only the first read waits: the section, loading its code beside Settings, can read again as it appears.
        let firstRead = true;
        await page.route(`${API_URL}/notifications`, async (route) => {
          if (firstRead) {
            firstRead = false;
            await holdUntilReleased();
          }
          return route.fulfill({json: settings()});
        });
        await page.route(`${API_URL}/notifications/preferences`, (route) =>
          route.fulfill({json: settings({preferences: {bankConnections: false}})}),
        );
        const requests = await recordSubscriptionRequests(page);
        await page.route(`${API_URL}/auth/logout`, async (route) => {
          await holdUntilReleased();
          return route.fulfill({json: {message: 'Logged out.'}});
        });

        try {
          await page.goto('/settings/notifications');
          await expect.poll(() => held.length).toBe(1);
          // Settings reads the same request, so the restore attempt starts only once that read is answered.
          await expect(
            settingsDialog(page).getByRole('heading', {name: 'Notifications'}),
          ).toBeVisible();
          await page.evaluate((hold) => {
            (window as unknown as {__push: PushStub}).__push[hold] = true;
          }, hold);
          held.shift()!();
          await expect.poll(async () => (await pushState(page)).held).toBe(1);

          if (interruption === 'logging out') {
            await page.getByTestId('log-out-button').click();
            // The attempt goes on while Wisp confirms the logout.
            await expect.poll(() => held.length).toBe(1);
          } else {
            const banks = page.getByRole('switch', {name: /^Bank connections/});
            await banks.click();
            await expect(banks).not.toBeChecked();
          }
          await page.evaluate((hold) => {
            const push = window as unknown as {__push: PushStub; __release: () => void};
            push.__push[hold] = false;
            push.__release();
          }, hold);
          await page.waitForTimeout(500);
          held.shift()?.();
          if (interruption === 'logging out') await expect(page).toHaveURL(/\/login/);

          const state = await pushState(page);
          expect(state.subscribeCalls).toBe(subscribeCalls);
          expect(state.subscribed).toBe(false);
          expect(requests).toEqual([]);
        } finally {
          for (const release of held) release();
        }
      });
    }
  }

  test('says how to unblock notifications when permission is refused', async ({page}) => {
    await stubPush(page, {answer: 'denied'});
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);

    await page.goto('/settings/notifications');
    await deviceSwitch(page).click();

    await expect(deviceRow(page)).toHaveText(
      'Blocked in this browser. Allow them in its site settings, then come back here.',
    );
    await expect(deviceSwitch(page)).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test('while its settings cannot load, still offers installing where the browser can', async ({
    page,
  }) => {
    await stubPush(page);
    await page.route(`${API_URL}/notifications`, (route) =>
      route.fulfill({status: 500, json: {message: 'Internal server error'}}),
    );
    await offerInstall(page);

    test.setTimeout(30000);
    await page.goto('/settings/notifications');
    // A failed load is retried three times, a few seconds apart, before it is reported.
    await expect(
      page.getByRole('heading', {name: "Couldn't load notification settings"}),
    ).toBeVisible({timeout: 15000});
    await page
      .getByRole('region', {name: 'This device', exact: true})
      .getByRole('button', {name: /^Install Wisp/})
      .click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as {installPrompts: string[]}).installPrompts),
      )
      .toEqual(['prompt']);
  });

  test('where the browser offers installing, keeps the switch and opens its install prompt from the row below', async ({
    page,
  }) => {
    await stubPush(page);
    await mockJson(page, `${API_URL}/notifications`, settings());
    await offerInstall(page);

    await page.goto('/settings/notifications');
    const device = page.getByRole('region', {name: 'This device', exact: true});
    await expect(deviceSwitch(page)).toBeVisible();
    const install = device.getByRole('button', {name: /^Install Wisp/});
    await expect(install).toHaveText(
      /^Install WispOpens from its own icon, without the browser's address bar\.$/,
    );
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
    await mockJson(page, `${API_URL}/notifications`, settings({publicKey: null}));

    await page.goto('/settings/notifications');

    await expect(deviceRow(page)).toHaveText("This server isn't set up to send notifications.");
    await expect(deviceSwitch(page)).toHaveCount(0);
    await expect(page.getByRole('switch', {name: /^Bank connections/})).toHaveCount(0);
  });

  test('offers no bank alerts to an account without bank sync', async ({page}) => {
    await stubPush(page);
    await mockJson(page, '**/accounts/me', {...account, bankSyncEnabled: false});
    await mockJson(page, `${API_URL}/notifications`, settings());

    await page.goto('/settings/notifications');

    await expect(deviceSwitch(page)).toBeVisible();
    await expect(page.getByRole('switch', {name: /^Bank connections/})).toHaveCount(0);
    await expect(page.getByRole('region', {name: 'Notify me about'})).toHaveCount(0);
  });

  for (const {device, userAgent, status, install} of [
    {
      device: 'an iPhone before iOS 16.4',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
      status: 'Notifications need iOS 16.4 or later. Update this device to turn them on.',
      // Home Screen apps came before notifications did, so installing is still offered.
      install: true,
    },
    {
      device: 'an Android browser tab',
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
      status:
        'On Android, install Wisp first: open the browser menu, choose Install app, and open Wisp from your home screen.',
      install: false,
    },
  ]) {
    test.describe(`on ${device}`, () => {
      test.use({userAgent});

      test('explains what to do instead of offering the switch, and subscribes nothing on its own', async ({
        page,
      }) => {
        await stubPush(page, {permission: 'granted'});
        await mockJson(page, `${API_URL}/notifications`, settings());
        const requests = await recordSubscriptionRequests(page);

        await page.goto('/settings/notifications');

        await expect(deviceRow(page)).toHaveText(status);
        await expect(deviceSwitch(page)).toHaveCount(0);
        await expect(page.getByRole('button', {name: /^Install Wisp/})).toHaveCount(
          install ? 1 : 0,
        );
        if (install) {
          // Before iOS 16.4 only Safari adds to the Home Screen, so the steps say where to go.
          await page.getByRole('button', {name: /^Install Wisp/}).click();
          await expect(
            page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'}),
          ).toContainText('On this iOS version, only Safari can do this.');
        }
        await page.waitForTimeout(1000);
        expect((await pushState(page)).subscribeCalls).toBe(0);
        expect(requests).toEqual([]);
      });
    });
  }

  test.describe('on an iPhone browser tab', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    });

    test('offers installing in place of the switch, opens the Home Screen steps, and subscribes nothing on its own', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      await mockJson(page, `${API_URL}/notifications`, settings());
      const requests = await recordSubscriptionRequests(page);

      await page.goto('/settings/notifications');
      const device = page.getByRole('region', {name: 'This device', exact: true});
      await expect(deviceSwitch(page)).toHaveCount(0);
      await device.getByRole('button', {name: /^Install Wisp to get notifications/}).click();
      await expect(page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'})).toBeVisible();
      expect((await pushState(page)).subscribeCalls).toBe(0);
      expect(requests).toEqual([]);
    });
  });

  test('saves the bank alert choice and puts it back when the save fails', async ({page}) => {
    await stubPush(page);
    await mockJson(page, `${API_URL}/notifications`, settings());
    const saves: unknown[] = [];
    let fail = false;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API_URL}/notifications/preferences`, async (route) => {
      saves.push(route.request().postDataJSON());
      if (fail) return route.fulfill({status: 500, json: {message: 'Internal server error'}});
      await held;
      return route.fulfill({json: settings({preferences: {bankConnections: false}})});
    });

    await page.goto('/settings/notifications');
    const topics = page.getByRole('region', {name: 'Notify me about', exact: true});
    await expect(topics).toContainText(
      'Alerts arrive between 09:00 and 21:00 your time, so ones found overnight wait until morning.',
    );
    const banks = topics.getByRole('switch', {name: /^Bank connections/});
    const line = topics.getByText(/^(Saving…|When a bank needs reconnecting or stops syncing)$/);
    await expect(banks).toBeChecked();

    await clickSwitchRowCorner(topics.getByTestId('bank-alerts-row'));
    try {
      await expect(banks).not.toBeChecked();
      await expect(line).toHaveText('Saving…');
      await expect(banks).toBeDisabled();
    } finally {
      release();
    }
    await expect(line).toHaveText('When a bank needs reconnecting or stops syncing');
    await expect(banks).not.toBeChecked();
    expect(saves).toEqual([{bankConnections: false}]);

    fail = true;
    await banks.click();
    const failure = page.getByText("Couldn't save the notification setting. Try again.");
    await expect(failure).toBeVisible();
    expect(await countAfterToasts(page, failure)).toBe(1);
    await expect(banks).not.toBeChecked();
    expect(saves).toEqual([{bankConnections: false}, {bankConnections: true}]);
  });

  test('the app icon counts transactions to review, and logging out clears it and this device', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted', subscribed: true});
    await mockJson(page, `${API_URL}/notifications`, settings());
    await mockJson(page, '**/bank-transactions/review-counts', {
      ...EMPTY_REVIEW_COUNTS,
      needsReview: 2,
      categorizationFailed: 1,
      uncategorized: 2,
    });
    const requests = await recordSubscriptionRequests(page);
    let loggedOut = false;
    await page.route('**/accounts/me', (route) =>
      loggedOut
        ? route.fulfill({status: 401, json: {message: 'Unauthorized'}})
        : route.fulfill({json: account}),
    );
    await page.route(`${API_URL}/auth/logout`, (route) => {
      loggedOut = true;
      return route.fulfill({json: {message: 'Logged out.'}});
    });

    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('On for this device');
    // One row can need attention for several reasons; the icon counts it once, like the tab.
    await expect.poll(async () => (await pushState(page)).badges).toEqual([2]);
    expect(requests).toEqual([{method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}}]);

    await page.getByTestId('log-out-button').click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(async () => (await pushState(page)).badges.slice(-1)[0]).toBe(0);
    expect((await pushState(page)).subscribed).toBe(false);
    // A logged-out device stays unsubscribed although notifications are still allowed.
    await page.waitForTimeout(1000);
    expect((await pushState(page)).subscribed).toBe(false);
    expect(requests).toHaveLength(1);

    await setPushOnLoad(page, {subscribed: false});
    loggedOut = false;
    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('On for this device');
    expect(requests).toEqual([
      {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}},
      {method: 'PUT', body: {endpoint: ENDPOINT, keys: KEYS}},
    ]);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });
  test('a subscribed device opened while Wisp is unreachable registers nothing and shows no error', async ({
    page,
  }) => {
    await stubPush(page, {permission: 'granted', subscribed: true});
    await mockJson(page, `${API_URL}/notifications`, settings());
    const requests = await recordSubscriptionRequests(page);
    await page.goto('/settings/notifications');
    await expect(deviceRow(page)).toHaveText('On for this device');
    await expect.poll(() => requests.length).toBe(1);
    // The saved account lets Wisp open without a connection.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
      .not.toBeNull();

    await page.route(`${API_URL}/**`, (route) => route.abort('internetdisconnected'));
    const attempts: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/notifications/subscriptions')) attempts.push(request.method());
    });
    const toasts = await recordToasts(page);
    await page.reload();

    await expect(page.locator('[role="status"]:visible', {hasText: /^Offline/})).toBeVisible();
    // The subscription check that would register this device has had time to run.
    await expect.poll(async () => (await pushState(page)).permission).toBe('granted');
    await page.waitForTimeout(1000);
    expect(await toasts()).toEqual([]);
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
      const toasts = await recordToasts(page);

      await page.goto('/settings/appearance');
      await expect.poll(() => reads.count).toBeGreaterThan(0);
      await page.waitForTimeout(1000);
      expect(await toasts()).toEqual([]);
      expect((await pushState(page)).subscribeCalls).toBe(0);
    });

    test('a failed registration does not read the settings again', async ({page}) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page, (route) => route.fulfill({json: settings()}));
      let registrations = 0;
      await page.route(`${API_URL}/notifications/subscriptions`, (route) => {
        registrations++;
        return route.fulfill({status: 500, json: {message: 'Internal server error'}});
      });

      await page.goto('/settings/appearance');
      await expect.poll(() => registrations).toBe(1);
      await expect.poll(async () => (await pushState(page)).subscribed).toBe(false);
      await page.waitForTimeout(1000);
      expect(reads.count).toBe(1);
      expect(registrations).toBe(1);
    });

    test('after opening while Wisp is unreachable, reads the settings only once Wisp confirms the session', async ({
      page,
    }) => {
      await stubPush(page, {permission: 'granted'});
      const reads = await countSettingsReads(page, (route) => route.fulfill({json: settings()}));
      await recordSubscriptionRequests(page);
      await page.goto('/settings/appearance');
      // The saved account lets Wisp open without a connection.
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('wisp-offline-cache')))
        .not.toBeNull();
      await expect.poll(() => reads.count).toBe(1);

      let confirm = () => {};
      const confirmation = new Promise<void>((resolve) => (confirm = resolve));
      await page.route('**/accounts/me', async (route) => {
        await confirmation;
        return route.fulfill({json: account});
      });
      await mockJson(page, `${API_URL}/health`, {status: 'ok'});
      let unreachable = true;
      await page.route(`${API_URL}/**`, (route) =>
        unreachable ? route.abort('internetdisconnected') : route.fallback(),
      );
      await setPushOnLoad(page, {subscribed: false});
      reads.count = 0;
      await page.reload();
      await expect(page.locator('[role="status"]:visible', {hasText: /^Offline/})).toBeVisible();

      // Reconnecting probes Wisp, then asks it to confirm the session, which is held here.
      unreachable = false;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.locator('[role="status"]:visible', {hasText: /^Offline/})).toBeHidden();
      await page.waitForTimeout(1000);
      expect(reads.count).toBe(0);

      confirm();
      await expect.poll(() => reads.count).toBe(1);
    });
  });
});
