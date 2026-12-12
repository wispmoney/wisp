import {TAG_COLORS, type TagWithCount} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {animationsSettled, expectTheme, storeTheme} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';

const account = createAccount({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Alex Example',
  email: 'alex@example.com',
});

test.use({
  viewport: {width: 320, height: 850},
  hasTouch: true,
  isMobile: true,
  storageState: {cookies: [], origins: []},
});

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) => route.fulfill({json: account}));
});

test('a logged-in device and its log-out confirmation wrap long IPv6 and location values on a phone', async ({
  page,
}) => {
  const location = 'An unusually long example city, region and country name';
  await page.route('**/auth/sessions', (route) =>
    route.fulfill({
      json: [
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
      ],
    }),
  );
  await page.goto('/settings/security');
  const row = page.getByTestId('session-card');
  await expect(row).toContainText(location);
  await animationsSettled(settingsDialog(page));
  const logOut = row.getByRole('button', {name: 'Log out Safari on a phone', exact: true});
  // The detail line wraps within its row and never runs under Log out.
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
  const dialog = overSettings(page);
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
  await expect(settingsDialog(page)).toBeVisible();
  await expect(logOut).toBeFocused();
});

test('a pending name save keeps running when its form is left, and the form opened again waits for it', async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await held;
    await route.fulfill({json: {...account, name: 'Another Example'}});
  });
  await page.goto('/settings/profile');
  const edit = page.getByTestId('edit-name-button');
  const settings = settingsDialog(page);
  await expect(edit).toBeVisible();
  await animationsSettled(settings);
  expect((await edit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await edit.tap();
  const form = settings.getByRole('region', {name: 'Change name'});
  await expect(form).toBeVisible();
  await page.getByTestId('name-input').fill('Another Example');
  const save = page.getByTestId('save-name-button');
  expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  try {
    await save.tap();
    await expect(form.getByRole('button', {name: 'Close', exact: true})).toBeEnabled();
    await settings.getByRole('button', {name: 'Back to Profile'}).tap();
    await expect(form).toBeHidden();
    // Opened again, the form waits for the save still running, then shows the saved name.
    await edit.tap();
    await expect(save).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByText('Name saved.', {exact: true})).toBeVisible();
  await expect(page.getByTestId('name-input')).toHaveValue('Another Example');
  await settings.getByRole('button', {name: 'Back to Profile'}).tap();
  await expect(page.getByTestId('current-account-name')).toHaveText('Another Example');
  await expect(edit).toBeFocused();
});

test('Edit tag opens without the keyboard, keeping focus in the form, and New tag opens ready to type', async ({
  page,
}) => {
  await page.route(`${API_URL}/tags`, (route) =>
    route.fulfill({
      json: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          name: 'Example trip',
          color: TAG_COLORS[0],
          transactionCount: 2,
        } satisfies TagWithCount,
      ],
    }),
  );
  await page.goto('/settings/tags');
  const settings = settingsDialog(page);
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

test('a successful name save returns keyboard focus to Edit', async ({page}) => {
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await route.fulfill({json: {...account, name: 'Another Example'}});
  });
  await page.goto('/settings/profile');
  await page.getByTestId('edit-name-button').click();
  await page.getByTestId('name-input').fill('Another Example');
  await page.getByTestId('save-name-button').click();
  await expect(settingsDialog(page).getByRole('region', {name: 'Change name'})).toBeHidden();
  await expect(page.getByTestId('edit-name-button')).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  test(`destructive confirmations use the destructive label colour (${theme})`, async ({page}) => {
    await storeTheme(page, theme);
    const session = {
      name: 'Chrome on a phone',
      ip: '192.0.2.1',
      location: 'Example City',
      deviceType: 'mobile',
      browserType: 'Chrome',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastSeenAt: '2026-01-01T00:00:00.000Z',
    };
    await page.route('**/auth/sessions', (route) =>
      route.fulfill({
        json: [
          {...session, id: 'current-session', isCurrent: true},
          {...session, id: 'other-session', isCurrent: false},
        ],
      }),
    );
    await page.goto('/settings/security');
    await expectTheme(page, theme);
    await page.getByTestId('revoke-all-sessions-button').click();
    const confirm = page.getByTestId('revoke-all-sessions-button-confirm');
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
