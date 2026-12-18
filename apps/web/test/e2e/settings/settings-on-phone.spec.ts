import type {Page} from '@playwright/test';
import {type Session, TAG_COLORS, type TagSaveRequest} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  profileSettings,
  securitySettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {animationsSettled, expectTheme, storeTheme} from '../../utils/layout';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';

test.use({
  viewport: {width: 320, height: 850},
  hasTouch: true,
  isMobile: true,
});

const holdNameSave = async (page: Page) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await held;
    await route.fallback();
  });
  return release;
};

test('a logged-in device and its log-out confirmation wrap long IPv6 and location values on a phone', async ({
  page,
  freshAccount: _account,
}) => {
  const location = 'An unusually long example city, region and country name';
  // The E2E stack reaches the API over local IPv4, which the API places as Localhost.
  await mockApi<Session[]>(page, '**/auth/sessions', [
    {
      id: 'example-session',
      name: 'Safari on a phone',
      ip: '2001:db8:1234:5678:1234:5678:1234:5678',
      location,
      deviceType: 'mobile',
      browserType: 'Safari',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastSeenAt: '2026-01-01T00:00:00.000Z',
      isCurrent: true,
    },
  ]);
  await page.goto('/settings/security');
  const row = securitySettings(page).thisDevice;
  await expect(row).toContainText(location);
  await animationsSettled(settingsDialog(page).root);
  const logOut = row.getByRole('button', {name: 'Log out Safari on a phone', exact: true});
  const detail = await row.getByText(location).evaluate((element) => ({
    box: element.getBoundingClientRect().toJSON() as DOMRect,
    lines: Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)),
    overflows: element.scrollWidth > element.clientWidth,
  }));
  const button = (await logOut.boundingBox())!;
  expect(
    detail.box.right <= button.x || detail.box.bottom <= button.y,
    'detail clear of Log out',
  ).toBe(true);
  expect(detail.lines).toBeGreaterThan(1);
  expect(detail.overflows).toBe(false);
  expect((await logOut.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await logOut.tap();
  const dialog = page.getByRole('dialog', {name: 'Log out this device?'});
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('data-vaul-drawer', '');
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box !== null && Math.abs(box.y + box.height - 850) <= 1;
    })
    .toBe(true);
  await expect(dialog).toContainText('2001:db8:1234:5678:1234:5678:1234:5678');
  const widths = await dialog.evaluate((element) => ({
    content: element.clientWidth,
    scroll: element.scrollWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.content);
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).tap();
  await expect(dialog).toBeHidden();
  await expect(settingsDialog(page).root).toBeVisible();
  await expect(logOut).toBeFocused();
});

test('a pending name save keeps running when its form is left, and the form opened again waits for it', async ({
  page,
  freshAccount: _account,
}) => {
  const release = await holdNameSave(page);
  const profile = profileSettings(page);
  await page.goto('/settings/profile');
  const settings = settingsDialog(page).root;
  await expect(profile.changeName).toBeVisible();
  await animationsSettled(settings);
  expect((await profile.changeName.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await profile.changeName.tap();
  await expect(profile.nameForm).toBeVisible();
  await profile.nameInput.fill('Another Example');
  expect((await profile.saveName.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const saving = profile.nameForm.getByRole('button', {name: 'Saving…'});
  try {
    await profile.saveName.tap();
    await expect(profile.nameForm.getByRole('button', {name: 'Close', exact: true})).toBeEnabled();
    await settings.getByRole('button', {name: 'Back to Profile'}).tap();
    await expect(profile.nameForm).toBeHidden();
    await profile.changeName.tap();
    await expect(saving).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByText('Name saved.', {exact: true})).toBeVisible();
  await expect(profile.nameInput).toHaveValue('Another Example');
  await settings.getByRole('button', {name: 'Back to Profile'}).tap();
  await expect(profile.name).toContainText('Another Example');
  await expect(profile.changeName).toBeFocused();
});

test('Edit tag opens without the keyboard, keeping focus in the form, and New tag opens ready to type', async ({
  page,
  freshAccount: _account,
}) => {
  const created = await page.request.post(`${API_URL}/tags`, {
    data: {name: 'Example trip', color: TAG_COLORS[0]} satisfies TagSaveRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(created.status()).toBe(201);
  await page.goto('/settings/tags');
  const settings = settingsDialog(page).root;
  await settings.getByRole('button', {name: /^Example trip/}).tap();
  const edit = settings.getByRole('region', {name: 'Edit tag'});
  const name = edit.getByRole('textbox', {name: 'Name'});
  await expect(edit).toBeFocused();
  await name.tap();
  await expect(name).toBeFocused();
  await settings.getByRole('button', {name: 'Back to Tags'}).tap();
  await settings.getByRole('button', {name: 'New tag', exact: true}).tap();
  await expect(
    settings.getByRole('region', {name: 'New tag'}).getByRole('textbox', {name: 'Name'}),
  ).toBeFocused();
});

test('a successful name save returns keyboard focus to Change name', async ({
  page,
  freshAccount: _account,
}) => {
  const profile = profileSettings(page);
  await page.goto('/settings/profile');
  await profile.rename('Another Example');
  await expect(profile.nameForm).toBeHidden();
  await expect(profile.changeName).toBeFocused();
  await expect(profile.name).toContainText('Another Example');
});

for (const theme of ['light', 'dark'] as const) {
  test(`destructive confirmations use the destructive label colour (${theme})`, async ({
    page,
    playwright,
    freshAccount,
  }) => {
    await logInOnOtherDevice(playwright, freshAccount);
    await storeTheme(page, theme);
    await page.goto('/settings/security');
    await expectTheme(page, theme);
    await expect(securitySettings(page).otherDevices).toContainText(OTHER_DEVICE);
    await securitySettings(page).logOutOthers.click();
    const confirm = securitySettings(page).confirmLogOutOthers;
    await expect(confirm).toBeVisible();
    const colours = await confirm.evaluate((button) => {
      const probe = document.createElement('span');
      probe.className = 'text-destructive-foreground';
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return {actual: getComputedStyle(button).color, expected};
    });
    expect(colours.actual).toBe(colours.expected);
  });
}
