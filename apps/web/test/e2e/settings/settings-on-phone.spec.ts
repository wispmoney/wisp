import type {Page} from '@playwright/test';
import {type Session} from '@wisp/contracts';

import {expect, profileSettings, securitySettings, settingsDialog, test} from '../../fixtures';
import {holdRequests, mockApi} from '../../utils/api-mocks';
import {pauseInstalledClock} from '../../utils/clock';
import {animationsSettled, boxOf, expectTheme, storeTheme} from '../../utils/layout';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.use({
  viewport: {width: 320, height: 850},
  hasTouch: true,
  isMobile: true,
});

const holdNameSave = (page: Page) => holdRequests(page, '**/accounts/me', {method: 'PATCH'});

test('a logged-in device and its log-out confirmation wrap long IPv6 and location values on a phone', async ({
  page,
  freshAccount: _account,
}) => {
  const location = 'An unusually long example city, region and country name';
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
  const logOut = row.getByRole('button', {name: /^Log out Safari on a phone/});
  const detail = await row.getByText(location).evaluate((element) => ({
    lines: Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)),
    overflows: element.scrollWidth > element.clientWidth,
  }));
  expect(detail.lines).toBeGreaterThan(1);
  expect(detail.overflows).toBe(false);
  expect((await logOut.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await logOut.tap();
  const dialog = page.getByRole('alertdialog', {name: 'Log out this device?'});
  await expect(dialog).toBeVisible();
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
    await expect(saving).toBeDisabled();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await settingsDialog(page).closeForm.tap();
    await expect(profile.nameForm).toBeHidden();
    await profile.changeName.tap();
    await expect(saving).toBeDisabled();
  } finally {
    release();
  }
  await expect(profile.saveName).toBeEnabled();
  await expect(profile.nameInput).toHaveValue('Another Example');
  await settingsDialog(page).closeForm.tap();
  await expect(page.getByText('Name saved.', {exact: true})).toBeVisible();
  await expect(profile.name).toContainText('Another Example');
  await expect(profile.changeName).toBeFocused();
});

for (const title of ['Change name', 'Month start'])
  test(`a double tap on a row opens ${title} and leaves it open, though the second tap lands beside it`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.clock.install();
    await page.goto('/settings/profile');
    const row = settingsDialog(page).root.getByRole('button', {
      name: title === 'Month start' ? /^Month start / : /^Name /,
    });
    await row.click({trial: true});
    const {x, y, width, height} = await boxOf(row);
    const [atX, atY] = [x + width / 2, y + height / 2];
    await pauseInstalledClock(page);
    await page.touchscreen.tap(atX, atY);
    await page.clock.runFor(150);
    await page.touchscreen.tap(atX, atY);
    const sheet = page.getByRole('dialog', {name: title, exact: true});
    await animationsSettled(sheet);
    expect((await boxOf(sheet)).y).toBeGreaterThan(atY);
    await page.clock.runFor(1_000);
    await page.touchscreen.tap(atX, atY);
    await page.clock.resume();
    await expect(sheet).toBeHidden();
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
    await securitySettings(page)
      .otherDevices.getByRole('button', {name: /^Log out /})
      .click();
    const confirm = page
      .getByRole('alertdialog', {name: /^Log out /})
      .getByRole('button', {name: 'Log out', exact: true});
    await expect(confirm).toBeVisible();
    const colours = await confirm.evaluate((button) => {
      const probe = document.createElement('span');
      probe.className = 'text-on-action';
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return {actual: getComputedStyle(button).color, expected};
    });
    expect(colours.actual).toBe(colours.expected);
  });
}
