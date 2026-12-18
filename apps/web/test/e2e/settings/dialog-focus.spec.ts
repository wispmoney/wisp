import type {Locator, Page} from '@playwright/test';
import {
  type PersonalAccessTokenCreateRequest,
  TAG_COLORS,
  type TagSaveRequest,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  type TestAccount,
  accountDeletion,
  expect,
  securitySettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectOnCard, expectTheme, storeTheme} from '../../utils/layout';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.use({viewport: {width: 390, height: 850}});

const TOKEN = 'Example integration';

async function createToken(page: Page, account: TestAccount) {
  const created = await page.request.post(`${API_URL}/personal-access-tokens`, {
    data: {name: TOKEN, password: account.password} satisfies PersonalAccessTokenCreateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(created.status()).toBe(201);
}

const drawers: {
  name: string;
  path: string;
  trigger: (page: Page) => Locator;
  dialog: string;
}[] = [
  {
    name: 'Delete account',
    path: '/settings/data',
    trigger: (page) => accountDeletion(page).open,
    dialog: 'Delete account',
  },
  {
    name: 'Export all data',
    path: '/settings/data',
    trigger: (page) => page.getByRole('button', {name: 'Export all data'}),
    dialog: 'Export all data',
  },
  {
    name: 'Revoke token',
    path: '/settings/integrations',
    trigger: (page) => page.getByRole('button', {name: `Revoke ${TOKEN}`}),
    dialog: `Revoke ${TOKEN}?`,
  },
  {
    name: 'Log out other devices',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).logOutOthers,
    dialog: 'Log out other devices',
  },
  {
    name: 'Log out this device',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).thisDevice.getByRole('button', {name: /^Log out /}),
    dialog: 'Log out this device?',
  },
  {
    name: 'Log out another device',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).otherDevices.getByRole('button', {name: /^Log out /}),
    dialog: `Log out ${OTHER_DEVICE}?`,
  },
];

test.beforeEach(async ({page, playwright, freshAccount}) => {
  await logInOnOtherDevice(playwright, freshAccount);
  await createToken(page, freshAccount);
});

const dismissals = [
  {dismissal: 'Escape', theme: 'light', dismiss: (dialog: Locator) => dialog.press('Escape')},
  {
    dismissal: 'Cancel',
    theme: 'dark',
    dismiss: (dialog: Locator) => dialog.getByRole('button', {name: 'Cancel', exact: true}).click(),
  },
] as const;

const primaryNavigation = (page: Page) =>
  page.getByRole('navigation', {name: 'Primary', includeHidden: true}).filter({visible: true});

for (const drawer of drawers) {
  for (const {dismissal, theme, dismiss} of dismissals) {
    test(`${drawer.name} drawer sits on the card colour in ${theme}, closes on ${dismissal}, keeping the tab bar and page in place, and refocuses its trigger`, async ({
      page,
    }) => {
      await storeTheme(page, theme);
      await page.goto(drawer.path);
      await expectTheme(page, theme);
      const tabBar = primaryNavigation(page);
      const readPlacement = () =>
        tabBar.evaluate((nav) => ({
          bottom: Math.round(nav.getBoundingClientRect().bottom),
          viewport: window.innerHeight,
          background: getComputedStyle(document.body).backgroundColor,
        }));
      const before = await readPlacement();
      expect(before.bottom).toBe(before.viewport);

      const trigger = drawer.trigger(page);
      await trigger.click();
      const dialog = page.getByRole('dialog', {name: drawer.dialog, exact: true});
      await expect(dialog).toBeVisible();
      expect(await readPlacement()).toEqual(before);
      await expect(dialog.getByRole('button', {name: 'Close', exact: true})).toHaveCount(0);
      await animationsSettled(dialog);
      await expectOnCard(dialog);

      await dismiss(dialog);
      expect(await readPlacement()).toEqual(before);

      await expect(dialog).toBeHidden();
      expect(await readPlacement()).toEqual(before);
      await expect(trigger).toBeFocused();
    });
  }
}

for (const drawer of drawers) {
  test(`${drawer.name} can be scrolled and cancelled in a short phone viewport`, async ({page}) => {
    await page.setViewportSize({width: 568, height: 320});
    await page.goto(drawer.path);
    const trigger = drawer.trigger(page);
    await trigger.click();
    const dialog = page.getByRole('dialog', {name: drawer.dialog, exact: true});
    await expect(dialog).toBeVisible();
    await animationsSettled(dialog);
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
    await dialog.hover();
    await page.mouse.wheel(0, 1000);
    const cancel = dialog.getByRole('button', {name: 'Cancel', exact: true});
    await expect(cancel).toBeInViewport({ratio: 1});
    await cancel.click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

const motionOf = (dialog: Locator) =>
  dialog.evaluate((element) => ({
    animation: getComputedStyle(element).animationName,
    transition: getComputedStyle(element).transitionDuration,
  }));

const still = (motion: Awaited<ReturnType<typeof motionOf>>) =>
  motion.animation === 'none' &&
  motion.transition.split(',').every((duration) => parseFloat(duration) === 0);

for (const width of [390, 1024]) {
  test(`Settings and the dialogs over it respect reduced motion at ${width}px`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width, height: 850});
    await page.goto('/settings/data');
    expect(still(await motionOf(settingsDialog(page).root))).toBe(true);
    const trigger = accountDeletion(page).open;
    await trigger.click();
    const dialog = accountDeletion(page).dialog;
    await expect(dialog).toBeVisible();
    expect(still(await motionOf(dialog))).toBe(true);
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

for (const width of [390, 1440]) {
  test(`Settings takes focus as it opens, keeps it inside, and gives it back to its opener at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 850});
    await page.goto('/');
    const gear = sidebar(page).settings;
    await gear.focus();
    await page.keyboard.press('Enter');
    const settings = settingsDialog(page).root;
    await expect(settings).toBeVisible();
    await animationsSettled(settings);
    await expectOnCard(settings);
    await expect(settings).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(settings.locator(':focus')).toHaveCount(1);
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press('Tab');
      await expect(settings.locator(':focus')).toHaveCount(1);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(settings.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(gear).toBeFocused();
  });
}

const TAGS = 24;

async function openMergePicker(page: Page) {
  const created = await Promise.all(
    Array.from({length: TAGS}, (_, index) =>
      page.request.post(`${API_URL}/tags`, {
        data: {
          name: `Example tag ${String(index + 1).padStart(2, '0')}`,
          color: TAG_COLORS[index % TAG_COLORS.length],
        } satisfies TagSaveRequest,
        headers: APP_ORIGIN_HEADERS,
      }),
    ),
  );
  expect(created.map((response) => response.status())).toEqual(Array(TAGS).fill(201));
  await page.goto('/settings/tags');
  const settings = settingsDialog(page).root;
  const trigger = settings.getByRole('button', {name: /^Example tag 01 /});
  await trigger.click();
  await settings
    .getByRole('region', {name: 'Edit tag'})
    .getByRole('button', {name: 'Merge into another tag'})
    .click();
  const dialog = settings.getByRole('region', {name: 'Merge tag'});
  await animationsSettled(settings);
  const settingsTop = (await boxOf(settings)).y;
  const field = dialog.getByRole('combobox', {name: 'Merge into'});
  await field.click();
  const picker = page.getByRole('dialog', {name: 'Merge into'});
  await expect(picker.getByRole('option')).toHaveCount(TAGS - 1);
  await animationsSettled(picker);
  return {trigger, settings, settingsTop, dialog, field, picker};
}

const scrollTopOf = (list: Locator) => list.evaluate((element) => element.scrollTop);
// True once a touch fling has stopped moving the list, so a following wheel is not swallowed by it.
const settled = (list: Locator) => {
  let last = -1;
  return async () => {
    const now = await scrollTopOf(list);
    const still = now === last;
    last = now;
    return still;
  };
};

// Touch input reaches the page only through Chromium's DevTools protocol.
async function flingByTouch(page: Page, list: Locator, browserName: string) {
  if (browserName !== 'chromium') return;
  const box = await boxOf(list);
  const touch = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height - 20;
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
  for (let step = 1; step <= 10; step++) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x, y: y - step * 16}],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await touch.detach();
  await expect.poll(() => scrollTopOf(list)).toBeGreaterThan(0);
  await expect.poll(settled(list)).toBe(true);
}

type MergePicker = Awaited<ReturnType<typeof openMergePicker>>;

for (const {name, viewport, dismissal, list: listOf, leave} of [
  {
    name: 'dropdown',
    viewport: {width: 1280, height: 720},
    dismissal: 'Escape',
    list: (picker: Locator) => picker.locator('[data-radix-scroll-area-viewport]'),
    leave: async (page: Page, {settings}: MergePicker) => {
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
    },
  },
  {
    name: 'sheet',
    viewport: {width: 390, height: 844},
    dismissal: 'Back',
    list: (picker: Locator) => picker.getByRole('listbox'),
    leave: async (_page: Page, {settings, dialog, trigger}: MergePicker) => {
      await settings.getByRole('button', {name: 'Back to Tags'}).click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    },
  },
] as const) {
  test(`the Tags merge ${name} scrolls by wheel and touch over Settings, and ${dismissal} then leaves the merge`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize(viewport);
    const merge = await openMergePicker(page);
    const {settingsTop, field, picker} = merge;
    const list = listOf(picker);

    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => scrollTopOf(list)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -3000);
    await expect.poll(() => scrollTopOf(list)).toBe(0);

    await flingByTouch(page, list, browserName);

    await list.hover();
    await page.mouse.wheel(0, 3000);
    await expect(picker.getByRole('option', {name: 'Example tag 24'})).toBeInViewport({ratio: 1});
    // An open sheet hides Settings behind it from roles.
    expect((await boxOf(page.getByRole('dialog', {name: 'Settings', includeHidden: true}))).y).toBe(
      settingsTop,
    );

    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(field).toBeFocused();

    await leave(page, merge);
  });
}

test('the Tags merge picker fits a short phone viewport and reaches its last tag', async ({
  page,
}) => {
  await page.setViewportSize({width: 568, height: 320});
  const {trigger, settings, dialog, field, picker} = await openMergePicker(page);
  const bounds = await boxOf(picker);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(320);
  await picker.getByRole('listbox').hover();
  await page.mouse.wheel(0, 3000);
  const last = picker.getByRole('option', {name: 'Example tag 24'});
  await expect(last).toBeInViewport({ratio: 1});
  await last.click();
  await expect(picker).toBeHidden();
  await expect(field).toHaveText('Example tag 24');
  const back = settings.getByRole('button', {name: 'Back to Tags'});
  await expect(back).toBeInViewport({ratio: 1});
  await back.click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('an export that fails to start after Back closed Settings says so in a toast', async ({
  page,
  freshAccount,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${API_URL}/data-exports`, async (route) => {
    await held;
    return fulfillJson(route, {message: 'Internal server error'}, 500);
  });
  const dialog = page.getByRole('dialog', {name: 'Export all data'});
  try {
    await page.goto('/');
    await sidebar(page).settings.click();
    await settingsDialog(page).section('Your data').click();
    await page.getByRole('button', {name: 'Export all data'}).click();
    await dialog.getByLabel('Current password').fill(freshAccount.password);
    await dialog.getByRole('button', {name: 'Export', exact: true}).click();
    await expect(dialog.getByRole('button', {name: 'Starting export…'})).toBeDisabled();
    await page.goBack();
    await expect(settingsDialog(page).root).toHaveCount(0);
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText("Couldn't start the export. Try again.");
  expect(
    await countAfterToasts(page, page.getByText("Couldn't start the export. Try again.")),
  ).toBe(1);
});
