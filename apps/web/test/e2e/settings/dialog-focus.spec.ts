import type {Locator, Page} from '@playwright/test';
import {type PersonalAccessTokenCreateRequest} from '@wisp/contracts';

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
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectOnCard,
  expectOnPaper,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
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
  closeButtons: number;
  sitsOn?: typeof expectOnPaper;
}[] = [
  {
    name: 'Delete account',
    path: '/settings/data',
    trigger: (page) => accountDeletion(page).open,
    dialog: 'Delete account',
    closeButtons: 1,
  },
  {
    name: 'Export all data',
    path: '/settings/data',
    trigger: (page) => page.getByRole('button', {name: 'Export all data'}),
    dialog: 'Export all data',
    closeButtons: 1,
  },
  {
    name: 'Revoke token',
    path: '/settings/integrations',
    trigger: (page) => page.getByRole('button', {name: `Revoke ${TOKEN}`}),
    dialog: `Revoke ${TOKEN}?`,
    closeButtons: 0,
    sitsOn: expectOnCard,
  },
  {
    name: 'Log out other devices',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).logOutOthers,
    dialog: 'Log out other devices',
    closeButtons: 0,
  },
  {
    name: 'Log out this device',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).thisDevice.getByRole('button', {name: /^Log out /}),
    dialog: 'Log out this device?',
    closeButtons: 0,
  },
  {
    name: 'Log out another device',
    path: '/settings/security',
    trigger: (page) => securitySettings(page).otherDevices.getByRole('button', {name: /^Log out /}),
    dialog: `Log out ${OTHER_DEVICE}?`,
    closeButtons: 0,
  },
];

test.beforeEach(async ({page, playwright, freshAccount}) => {
  await logInOnOtherDevice(playwright, freshAccount);
  await createToken(page, freshAccount);
});

const leaveButton = (dialog: Locator) => dialog.getByRole('button', {name: /^(Close|Cancel)$/});

const dismissals = [
  {dismissal: 'Escape', theme: 'light', dismiss: (dialog: Locator) => dialog.press('Escape')},
  {
    dismissal: 'its button',
    theme: 'dark',
    dismiss: (dialog: Locator) => leaveButton(dialog).click(),
  },
] as const;

const confirmation = (page: Page, name: string) =>
  page
    .getByRole('dialog', {name, exact: true})
    .or(page.getByRole('alertdialog', {name, exact: true}));

for (const drawer of drawers) {
  for (const {dismissal, theme, dismiss} of dismissals) {
    test(`${drawer.name} sits on its own surface in ${theme}, closes on ${dismissal}, keeping the page in place, and refocuses its trigger`, async ({
      page,
    }) => {
      await storeTheme(page, theme);
      await page.goto(drawer.path);
      await expectTheme(page, theme);
      const trigger = drawer.trigger(page);
      await expect(trigger).toBeVisible();
      await trigger.focus();
      const title = page.locator('[data-settings] h1');
      const readPlacement = async () => ({
        y: Math.round((await boxOf(title)).y),
        background: await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
      });
      const before = await readPlacement();

      await trigger.click();
      const dialog = confirmation(page, drawer.dialog);
      await expect(dialog).toBeVisible();
      expect(await readPlacement()).toEqual(before);
      await expect(dialog.getByRole('button', {name: 'Close', exact: true})).toHaveCount(
        drawer.closeButtons,
      );
      await animationsSettled(dialog);
      await (drawer.sitsOn ?? expectOnPaper)(dialog);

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
    const dialog = confirmation(page, drawer.dialog);
    await expect(dialog).toBeVisible();
    await animationsSettled(dialog);
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
    await dialog.hover();
    await page.mouse.wheel(0, 1000);
    await expect(leaveButton(dialog)).toBeInViewport({ratio: 1});
    await leaveButton(dialog).click();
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
  test(`a dialog over Settings respects reduced motion at ${width}px`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width, height: 850});
    await page.goto('/settings/data');
    const trigger = accountDeletion(page).open;
    await trigger.click();
    const dialog = accountDeletion(page).dialog;
    await expect(dialog).toBeVisible();
    expect(still(await motionOf(dialog))).toBe(true);
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test('an export that fails to start after Settings was left says so in a toast', async ({
  page,
  freshAccount,
}) => {
  const release = await holdRequests(page, `${API_URL}/data-exports`, {
    then: (route) => fulfillError(route, 500),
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
    await expect(dialog).toBeHidden();
    await page.goBack();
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
