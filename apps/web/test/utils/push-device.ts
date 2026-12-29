import type {Page, Route} from '@playwright/test';
import type {NotificationSettings} from '@wisp/contracts';

import {API_URL} from '../fixtures';
import {fulfillJson} from './api-mocks';

const PUBLIC_KEY =
  'BE9REd2wuwnXNoYqo5snAjISJAwtTxv9Y3vH7d8WU9xUcmm7iivjJ6eypA8yRl59qfLWC9mWQIg-cgrpoaiq2zA';
export const ENDPOINT = `https://fcm.googleapis.com/fcm/send/example-${crypto.randomUUID()}`;
export const KEYS = {p256dh: 'BExampleP256dhKey', auth: 'ExampleAuthKey'};

export type PushStub = {
  permission: NotificationPermission;
  answer: NotificationPermission;
  permissionRequests: number;
  subscribed: boolean;
  // iOS: may fail a subscribe call that no click started.
  subscribeRefusals: number;
  holdSubscribe: boolean;
  holdReady: boolean;
  held: number;
  subscribeCalls: number;
  subscribeKeyLength: number | null;
  subscriptionReads: number;
  readsFail: boolean;
  badges: number[];
};

export async function stubPush(page: Page, initial: Partial<PushStub> = {}) {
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
        subscriptionReads: 0,
        readsFail: false,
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
        getSubscription: () => {
          state.subscriptionReads++;
          if (state.readsFail) return Promise.reject(new DOMException('Example', 'AbortError'));
          return Promise.resolve(state.subscribed ? subscription : null);
        },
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

export const setPushOnLoad = (page: Page, values: Partial<PushStub>) =>
  page.evaluate((values) => sessionStorage.setItem('push-stub', JSON.stringify(values)), values);

export const pushState = (page: Page) =>
  page.evaluate(() => (window as unknown as {__push: PushStub}).__push);

export const setPush = (page: Page, values: Partial<PushStub>) =>
  page.evaluate(
    (values) => void Object.assign((window as unknown as {__push: PushStub}).__push, values),
    values,
  );

export async function serveWithPushKey(route: Route) {
  const response = await route.fetch();
  const settings = (await response.json()) as NotificationSettings;
  await fulfillJson<NotificationSettings>(route, {...settings, publicKey: PUBLIC_KEY}, response);
}

export async function withPushKey(page: Page) {
  for (const path of ['/notifications', '/notifications/preferences'])
    await page.route(`${API_URL}${path}`, (route) => serveWithPushKey(route));
}

export async function recordSubscriptionRequests(page: Page) {
  const requests: {method: string; body: unknown}[] = [];
  await page.route(`${API_URL}/notifications/subscriptions`, (route) => {
    const request = route.request();
    requests.push({method: request.method(), body: request.postDataJSON()});
    return route.continue();
  });
  return requests;
}
