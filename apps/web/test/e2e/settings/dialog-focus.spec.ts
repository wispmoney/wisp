import type {Locator, Page} from '@playwright/test';
import {TAG_COLORS, type TagWithCount} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockBankConnections, mockEmptyHome} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectOnCard, expectTheme, storeTheme} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const account = createAccount({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Alex Example',
  email: 'alex@example.com',
});

const session = (id: string, isCurrent: boolean) => ({
  id,
  name: isCurrent ? 'Safari on a phone' : 'Firefox on a laptop',
  ip: '192.0.2.1',
  location: 'Example City',
  deviceType: isCurrent ? 'mobile' : 'desktop',
  browserType: isCurrent ? 'Safari' : 'Firefox',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  isCurrent,
});

// Phone width, so every settings dialog renders as a drawer above the tab bar.
test.use({viewport: {width: 390, height: 850}, storageState: {cookies: [], origins: []}});

const token = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Example integration',
  prefix: 'wisp_pat_example',
  scopes: ['read'],
  createdAt: '2026-01-02T12:00:00.000Z',
  lastUsedAt: null,
  expiresAt: null,
};

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
  await page.route('**/auth/sessions', (route) =>
    route.fulfill({json: [session('current', true), session('other', false)]}),
  );
  await page.route(`${API_URL}/data-exports/latest`, (route) =>
    route.fulfill({json: {export: null}}),
  );
  await page.route(`${API_URL}/personal-access-tokens`, (route) => route.fulfill({json: [token]}));
});

const drawers: {path: string; trigger: string; current?: boolean; cancel?: string}[] = [
  {path: '/settings/data', trigger: 'delete-account-button'},
  {path: '/settings/data', trigger: 'data-export-button'},
  {path: '/settings/integrations', trigger: 'revoke-token-button'},
  {path: '/settings/security', trigger: 'revoke-all-sessions-button'},
  {path: '/settings/security', trigger: 'log-out-session-button', current: true},
  {path: '/settings/security', trigger: 'log-out-session-button', current: false},
];

const triggerOf = (page: Page, {trigger, current}: (typeof drawers)[number]) =>
  current === undefined
    ? page.getByTestId(trigger)
    : page
        .getByTestId('session-card')
        .and(page.locator(`[data-current-session="${current}"]`))
        .getByTestId(trigger);

for (const drawer of drawers) {
  const {path, trigger: testId, cancel = 'Cancel'} = drawer;
  const name =
    drawer.current === undefined
      ? testId
      : `${testId} (${drawer.current ? 'this device' : 'other'})`;
  for (const dismissal of ['Escape', cancel] as const) {
    const theme = dismissal === 'Escape' ? 'light' : 'dark';
    test(`${name} drawer sits on the card colour in ${theme}, closes on ${dismissal}, keeping the tab bar and page in place, and refocuses its trigger`, async ({
      page,
    }) => {
      await storeTheme(page, theme);
      await page.goto(path);
      await expectTheme(page, theme);
      const tabBar = page.getByTestId('app-tab-bar');
      const readPlacement = () =>
        tabBar.evaluate((nav) => ({
          bottom: Math.round(nav.getBoundingClientRect().bottom),
          viewport: window.innerHeight,
          background: getComputedStyle(document.body).backgroundColor,
        }));
      const before = await readPlacement();
      expect(before.bottom).toBe(before.viewport);

      const trigger = triggerOf(page, drawer);
      await trigger.click();
      const dialog = overSettings(page);
      await expect(dialog).toBeVisible();
      expect(await readPlacement()).toEqual(before);
      await expect(
        dialog.getByRole('button', {name: cancel === 'Cancel' ? 'Close' : 'Cancel', exact: true}),
      ).toHaveCount(0);
      await animationsSettled(dialog);
      await expectOnCard(dialog);

      if (dismissal === 'Escape') await page.keyboard.press('Escape');
      else await dialog.getByRole('button', {name: cancel, exact: true}).click();
      // Read mid-close, while the drawer is still animating out.
      expect(await readPlacement()).toEqual(before);

      await expect(dialog).toBeHidden();
      expect(await readPlacement()).toEqual(before);
      await expect(trigger).toBeFocused();
    });
  }
}

for (const drawer of drawers) {
  const {path, trigger: testId, cancel: cancelLabel = 'Cancel'} = drawer;
  const name =
    drawer.current === undefined
      ? testId
      : `${testId} (${drawer.current ? 'this device' : 'other'})`;
  test(`${name} can be scrolled and cancelled in a short phone viewport`, async ({page}) => {
    await page.setViewportSize({width: 568, height: 320});
    await page.goto(path);
    const trigger = triggerOf(page, drawer);
    await trigger.click();
    const dialog = overSettings(page);
    await expect(dialog).toBeVisible();
    await animationsSettled(dialog);
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
    await dialog.hover();
    await page.mouse.wheel(0, 1000);
    const cancel = dialog.getByRole('button', {name: cancelLabel, exact: true});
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

for (const width of [390, 1024]) {
  test(`Settings and the dialogs over it respect reduced motion at ${width}px`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width, height: 850});
    await page.goto('/settings/data');
    const still = (motion: Awaited<ReturnType<typeof motionOf>>) =>
      motion.animation === 'none' &&
      motion.transition.split(',').every((duration) => parseFloat(duration) === 0);
    expect(still(await motionOf(settingsDialog(page)))).toBe(true);
    const trigger = page.getByTestId('delete-account-button');
    await trigger.click();
    const dialog = overSettings(page);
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
    await mockEmptyHome(page);
    await mockBankConnections(page, []);
    await page.goto('/');
    const gear = (
      width < 768 ? page.getByTestId('app-phone-header') : page.getByTestId('app-sidebar')
    ).getByRole('link', {name: 'Settings', exact: true});
    await gear.focus();
    await page.keyboard.press('Enter');
    const settings = settingsDialog(page);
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

const tags: TagWithCount[] = Array.from({length: 24}, (_, index) => ({
  id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
  name: `Example tag ${index + 1}`,
  color: TAG_COLORS[index % TAG_COLORS.length],
  transactionCount: index + 1,
}));

async function openMergePicker(page: Page) {
  await page.route(`${API_URL}/tags`, (route) => route.fulfill({json: tags}));
  await page.goto('/settings/tags');
  const settings = settingsDialog(page);
  const trigger = settings.getByRole('button', {name: /^Example tag 1 \d+ transactions?$/});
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
  await expect(picker.getByRole('option')).toHaveCount(tags.length - 1);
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

for (const {name, viewport, dismissal} of [
  {name: 'dropdown', viewport: {width: 1280, height: 720}, dismissal: 'Escape'},
  {name: 'sheet', viewport: {width: 390, height: 844}, dismissal: 'Back'},
] as const) {
  test(`the Tags merge ${name} scrolls by wheel and touch over Settings, and ${dismissal} then leaves the merge`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize(viewport);
    const {trigger, settings, settingsTop, dialog, field, picker} = await openMergePicker(page);
    const list =
      name === 'dropdown'
        ? picker.locator('[data-radix-scroll-area-viewport]')
        : picker.getByRole('listbox');

    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => scrollTopOf(list)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -3000);
    await expect.poll(() => scrollTopOf(list)).toBe(0);

    if (browserName === 'chromium') {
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

    await list.hover();
    await page.mouse.wheel(0, 3000);
    await expect(picker.getByRole('option', {name: 'Example tag 24'})).toBeInViewport({ratio: 1});
    // By test id: an open sheet hides Settings behind it from roles.
    expect((await boxOf(page.getByTestId('settings-dialog'))).y).toBe(settingsTop);

    // The first Escape closes only the list.
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(field).toBeFocused();

    if (dismissal === 'Escape') {
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
    } else {
      await settings.getByRole('button', {name: 'Back to Tags'}).click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }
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
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${API_URL}/data-exports`, async (route) => {
    await held;
    return route.fulfill({status: 500, json: {message: 'Internal server error'}});
  });
  await mockEmptyHome(page);
  await mockBankConnections(page, []);
  try {
    await page.goto('/');
    await page.getByRole('link', {name: 'Settings', exact: true}).first().click();
    await settingsDialog(page).getByRole('link', {name: 'Your data'}).click();
    await page.getByTestId('data-export-button').click();
    await overSettings(page).getByLabel('Current password').fill('example-password');
    await page.getByTestId('data-export-confirm').click();
    await expect(page.getByTestId('data-export-confirm')).toHaveText('Starting export…');
    await page.goBack();
    await expect(settingsDialog(page)).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator('[data-sonner-toast]')).toContainText(
    "Couldn't start the export. Try again.",
  );
  expect(
    await countAfterToasts(page, page.getByText("Couldn't start the export. Try again.")),
  ).toBe(1);
});
