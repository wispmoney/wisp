import {BrowserContext, Page} from '@playwright/test';
import type {PersonalAccessToken, PersonalAccessTokenCreateRequest, Session} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  home,
  loginForm,
  profileSettings,
  securitySettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {errorReply, fulfillJson, holdRequests, mockApi} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {animationsSettled, atLargeText, boxOf} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

const confirmation = (page: Page) => page.getByRole('alertdialog', {name: /^Log out /});

const tokensUrl = `${API_URL}/personal-access-tokens`;

async function untilTokensRead(page: Page, act: () => unknown) {
  const read = page.waitForResponse(tokensUrl);
  await act();
  await read;
  await nextFrames(page);
}

const withToken = (expiresAt: string): PersonalAccessToken[] => [
  {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Example tool',
    prefix: 'wisp_pat_exam',
    scopes: ['read'],
    createdAt: '2020-01-01T00:00:00.000Z',
    lastUsedAt: null,
    expiresAt,
  },
];

test.describe('Account Settings: Sessions', () => {
  let page2: Page;
  let context2: BrowserContext | undefined;

  test.beforeEach(async ({browser, page, freshAccount}) => {
    context2 = await browser.newContext({storageState: {cookies: [], origins: []}});
    page2 = await context2.newPage();
    await loginForm(page2).logIn(freshAccount.email, freshAccount.password);
    await home(page2).arrived();
    await sidebar(page2).settings.click();
    await expect(page2).toHaveURL(/\/settings\/profile$/);
    await expect(profileSettings(page2).email).toContainText(freshAccount.email);

    await untilTokensRead(page, () => page.goto('/settings/security'));
    await expect(securitySettings(page).devices).toHaveCount(2);
  });

  test.afterEach(async () => {
    await context2?.close();
    context2 = undefined;
  });

  test('logs another device out after a confirmation over Settings that shows which device it is, ending it on that device', async ({
    page,
  }) => {
    const otherSessionCard = securitySettings(page).otherDevices.first();
    await expect(otherSessionCard).toContainText(/ on .*Active /);
    await otherSessionCard.getByRole('button', {name: /^Log out .+ on .+/}).click();
    const dialog = confirmation(page);
    await expect(dialog.getByRole('heading')).toHaveText(/^Log out .+ on .+\?$/);
    await expect(dialog.getByText(/^Active /)).toBeVisible();
    await expect(dialog.getByText('IP address', {exact: true})).toBeVisible();
    await dialog.getByRole('button', {name: 'Log out', exact: true}).click();

    await expect(dialog).toBeHidden();
    await expect(settingsDialog(page).root).toBeVisible();
    await expect(page.getByText('Device logged out.')).toBeVisible();
    await expect(otherSessionCard).toBeHidden();

    await page2.reload();
    await expect(page2).toHaveURL('/login');
    await expect(loginForm(page2).email).toBeVisible();
  });

  test('logging out a device that already logged out says so and drops it from the list', async ({
    page,
  }) => {
    await settingsDialog(page2).logOut();
    await expect(page2).toHaveURL('/login');

    await securitySettings(page).logOutDevice(securitySettings(page).otherDevices.first());

    const notFound = toasts(page).filter({hasText: "Couldn't find that device"});
    await expect(notFound).toContainText('It may already be logged out.');
    expect(await countAfterToasts(page, notFound)).toBe(1);
    await expect(securitySettings(page).devices).toHaveCount(1);
  });

  test('lists this device first and logs out every other device after a confirmation', async ({
    page: page1,
  }) => {
    const security = securitySettings(page1);
    await expect(security.devices).toHaveCount(2);
    await expect(security.devices.first()).toContainText('This device');

    const dialog = confirmation(page1);
    await security.logOutOthers.click();
    await expect(dialog).toHaveAccessibleDescription('Log out every device except this one?');
    await page1.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(settingsDialog(page1).root).toBeVisible();
    await expect(security.logOutOthers).toBeFocused();
    await expect(security.devices).toHaveCount(2);

    await security.logOutOthers.click();
    await security.confirmLogOutOthers.click();

    await expect(page1.getByText('Other devices logged out.', {exact: true})).toBeVisible();
    await expect(security.thisDevice).toBeVisible();
    await expect(security.devices).toHaveCount(1);
    await expect(security.logOutOthers).toBeHidden();
    await expect(security.thisDevice.getByRole('button')).toBeFocused();
  });

  const expiring = (date: string) => (page: Page) =>
    mockApi<PersonalAccessToken[]>(page, tokensUrl, withToken(`${date}T00:00:00.000Z`));
  for (const {tokens, reply, says} of [
    {
      tokens: 'a working token',
      reply: expiring('2999-01-01'),
      says: ' Access tokens keep working.',
    },
    {tokens: 'only an expired token', reply: expiring('2020-01-01'), says: ''},
    {
      tokens: 'tokens that cannot be read',
      reply: (page: Page) => errorReply(page, tokensUrl, {status: 500}),
      says: ' Access tokens keep working.',
    },
  ])
    test(`with ${tokens}, the question before logging out other devices is "Log out every device except this one?${says}"`, async ({
      page,
    }) => {
      await reply(page);
      await untilTokensRead(page, () => page.reload());
      await securitySettings(page).logOutOthers.click();
      await expect(confirmation(page)).toHaveAccessibleDescription(
        `Log out every device except this one?${says}`,
      );
    });

  test('the question before logging out other devices warns about tokens until the newest answer is in, then says what it says', async ({
    page,
    freshAccount,
  }) => {
    const {section} = settingsDialog(page);
    const {logOutOthers} = securitySettings(page);
    const question = confirmation(page);
    const asks = 'Log out every device except this one?';
    const warns = `${asks} Access tokens keep working.`;
    const askWhileReading = async () => {
      await section('Profile').click();
      await expect(logOutOthers).toBeHidden();
      const release = await holdRequests(page, tokensUrl, {method: 'GET', times: 1});
      await section('Security').click();
      await logOutOthers.click();
      await expect.poll(() => release.held.length).toBe(1);
      await expect(question).toHaveAccessibleDescription(warns);
      return release;
    };
    await untilTokensRead(page, await askWhileReading());
    await expect(question).toHaveAccessibleDescription(asks);
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();

    const created = await page.request.post(tokensUrl, {
      data: {
        name: 'Example tool',
        password: freshAccount.password,
      } satisfies PersonalAccessTokenCreateRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(created.status()).toBe(201);
    await untilTokensRead(page, await askWhileReading());
    await expect(question).toHaveAccessibleDescription(warns);
  });

  test('logs this device out after its confirmation', async ({page}) => {
    const expectNoSessionWarning = watchSessionWarning(page);
    await securitySettings(page).logOutDevice(securitySettings(page).thisDevice);

    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expectNoSessionWarning();
  });

  test('Log out at the foot of Settings returns to login without a session warning', async ({
    page,
  }) => {
    const expectNoSessionWarning = watchSessionWarning(page);
    await settingsDialog(page).logOut();

    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    await expectNoSessionWarning();
  });
});

function watchSessionWarning(page: Page) {
  let inFlight = 0;
  let lastActivity = Date.now();
  const track = (change: number) => (request: {url: () => string}) => {
    if (!request.url().startsWith(API_URL)) return;
    inFlight += change;
    lastActivity = Date.now();
  };
  page.on('request', track(1));
  page.on('requestfinished', track(-1));
  page.on('requestfailed', track(-1));
  return async () => {
    await expect.poll(() => inFlight === 0 && Date.now() - lastActivity >= 500).toBe(true);
    expect(await countAfterToasts(page, page.getByText('You were logged out'))).toBe(0);
  };
}

const LONG_DEVICES: Session[] = [true, false].map((isCurrent) => ({
  id: `example-device-${isCurrent}`,
  name: 'Samsung Internet on the family tablet that stays in the kitchen of the holiday home',
  ip: '2001:db8:1234:5678:9abc:def0:1234:5678',
  location: 'Sankt Gallenkirch, Vorarlberg, Republik Österreich',
  deviceType: 'tablet',
  browserType: 'Samsung Internet',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  isCurrent,
}));

for (const count of [1, 2])
  test(`on a phone with larger text, ${count} of a person's devices arrive without moving, and a question with a long name opens at its top`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 320, height: 568});
    const release = await holdRequests(page, '**/auth/sessions', {
      then: (route) => fulfillJson<Session[]>(route, LONG_DEVICES.slice(0, count)),
    });
    await page.goto('/settings/security');
    const devices = settingsDialog(page).root.getByRole('region', {name: 'Logged-in devices'});
    await expect(devices.getByText('Loading devices')).toBeAttached();
    await atLargeText(page, async () => {
      const list = devices.getByText('Loading devices').locator('..');
      const before = (await boxOf(list)).y;
      release();
      await expect(devices.getByRole('listitem')).toHaveCount(count);
      expect((await boxOf(devices.getByRole('list'))).y).toBe(before);

      await devices.getByRole('listitem').last().getByRole('button').click();
      const question = page.getByRole('alertdialog', {name: /^Log out /});
      await animationsSettled(question);
      await expect(question.getByRole('button', {name: 'Cancel'})).toBeFocused();
      const scroller = await boxOf(question);
      expect((await boxOf(question.getByRole('heading'))).y).toBeGreaterThan(scroller.y);
    });
  });
