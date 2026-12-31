import {type Locator, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {openCatalogue as openSections} from '../utils/catalogue';
import {recordCopies} from '../utils/clipboard';
import {tabTo} from '../utils/keyboard';
import {animationsSettled, atLargeText, atUsualText, boxOf, layoutShifts} from '../utils/layout';
import {countAfterToasts, toasts} from '../utils/toasts';

const PHONE = {width: 320, height: 844};
const WIDE = {width: 1280, height: 900};

const sample = (page: Page, name: string) => page.locator(`[data-sample="${name}"]`);
const layer = (page: Page) => page.locator('[data-layer]:not([data-layer="tooltip"])');

const SECTIONS = [
  'form-fields',
  'refused',
  'refused-choices',
  'select-fields',
  'form-messages',
  'failures',
  'date-ranges',
];
const openCatalogue = (page: Page) => openSections(page, {sections: SECTIONS});

const places = (part: Locator) =>
  part.evaluate((element) =>
    [element, ...element.querySelectorAll('p, h2, label, button, input:not([aria-hidden])')].map(
      (one) => {
        const {top, left, width, height} = one.getBoundingClientRect();
        const from = one.closest('[data-layer]')?.getBoundingClientRect();
        let scrolled = 0;
        for (let parent = one.parentElement; from && parent; parent = parent.parentElement)
          if (!parent.matches('html, body')) scrolled += parent.scrollTop;
        return {
          top: from ? top - from.top + scrolled : top + scrollY,
          left: from ? left - from.left : left,
          width,
          height,
        };
      },
    ),
  );

const recordAlerts = (page: Page) =>
  page.evaluate(() => {
    const alerts: string[] = [];
    Object.assign(window, {alerts});
    const texts = () =>
      new Map(
        [...document.querySelectorAll('[role=alert]')].map((one) => [one, one.textContent.trim()]),
      );
    let last = texts();
    new MutationObserver(() => {
      const now = texts();
      for (const [alert, text] of now) if (text && text !== last.get(alert)) alerts.push(text);
      last = now;
    }).observe(document.body, {childList: true, subtree: true, characterData: true});
  });
const alerts = (page: Page) =>
  page.evaluate(() => (window as unknown as {alerts: string[]}).alerts);

const selectedText = (input: Locator) =>
  input.evaluate((element: HTMLInputElement) =>
    element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
  );

test('a refused password, then a refused code, are said on their field, which takes focus with its text selected', async ({
  page,
}) => {
  await openCatalogue(page);
  await recordAlerts(page);
  const form = sample(page, 'refused-form');
  const password = form.getByLabel('Current password', {exact: true});
  const code = form.getByLabel('Code from your authenticator app');
  const send = form.locator('button[type=submit]');
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await expect(password).toHaveAttribute('autocapitalize', 'none');
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(code).toHaveAttribute('inputmode', 'numeric');

  await password.fill('example-password');
  await form.getByRole('button', {name: 'Show password'}).click();
  await expect(password).toHaveAttribute('type', 'text');
  await form.getByRole('button', {name: 'Hide password'}).click();
  await expect(password).toHaveAttribute('type', 'password');
  await code.fill('12-34 56 78');
  await expect(code).toHaveValue('123456');
  const before = await places(form);

  await send.focus();
  await page.keyboard.press('Enter');
  await expect(send).toHaveAccessibleName('Checking…');
  await expect(send).toBeFocused();
  await expect(password).toHaveAttribute('readonly');
  await expect(password).toBeFocused();
  await expect(password).toHaveAccessibleDescription(/That password is wrong/);
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  expect(await selectedText(password)).toBe('example-password');
  expect(layoutShifts(before, await places(form))).toEqual([]);

  await page.keyboard.type('another-password');
  await expect(password).not.toHaveAttribute('aria-invalid');
  await page.keyboard.press('Enter');
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription(/That code didn't work/);
  expect(await selectedText(code)).toBe('123456');
  expect(layoutShifts(before, await places(form))).toEqual([]);
  expect(await alerts(page)).toEqual([
    'That password is wrong. Enter your current password.',
    "That code didn't work. Enter a new one.",
  ]);
});

test('a refused select, then a refused choice, take focus and say why, also on a second try', async ({
  page,
}) => {
  await openCatalogue(page);
  const form = sample(page, 'refused-choices');
  const send = form.getByRole('button', {name: 'Create token'});
  const lifetime = form.getByRole('button', {name: 'Token works for'});
  const before = await places(form);
  await send.click();
  await expect(lifetime).toBeFocused();
  await send.click();
  await expect(lifetime).toBeFocused();
  await expect(lifetime).toHaveAttribute('aria-invalid', 'true');
  await expect(lifetime).toHaveAccessibleDescription(/Choose 30 days or 90 days/);
  await lifetime.click();
  await layer(page).locator('[data-option]', {hasText: '90 days'}).click();
  await expect(lifetime).toHaveAccessibleName('Token works for 90 days');
  await expect(lifetime).not.toHaveAttribute('aria-invalid');
  await send.click();
  await expect(form.getByRole('radio').first()).toBeFocused();
  const history = form.getByRole('radiogroup', {name: 'What happens to the history'});
  await expect(history).toHaveAttribute('aria-invalid', 'true');
  await expect(history).toHaveAccessibleDescription('Choose what happens to the history.');
  expect(layoutShifts(before, await places(form))).toEqual([]);
  await history.getByRole('radio').first().click();
  await expect(history).not.toHaveAttribute('aria-invalid');
});

test('a login code can be typed as a backup code instead', async ({page}) => {
  await openCatalogue(page);
  const form = sample(page, 'refused-form');
  const code = form.getByLabel('Code from your authenticator app');
  await code.fill('123456');
  await form.getByRole('button', {name: 'Use a backup code'}).click();
  const backup = form.getByLabel('Backup code');
  await expect(backup).toBeFocused();
  await expect(backup).toHaveValue('');
  await expect(backup).toHaveAttribute('autocapitalize', 'none');
  await expect(backup).toHaveAttribute('inputmode', 'text');
  await page.keyboard.type('ab12c-3de4f');
  await expect(backup).toHaveValue('ab12c-3de4f');
  await form.getByRole('button', {name: 'Use your authenticator app'}).click();
  await expect(code).toBeFocused();
  await expect(code).toHaveValue('');
});

test('a copied text says so for a moment; a browser that refuses gets a line to copy by hand', async ({
  page,
}) => {
  const copies = await recordCopies(page);
  await openCatalogue(page);
  const part = sample(page, 'copy');
  const before = await places(part);
  const field = part.getByLabel('Access token');
  await field.focus();
  const token = await field.inputValue();
  expect(await selectedText(field)).toBe(token);
  await part.getByRole('button', {name: 'Copy token'}).click();
  await expect(part.getByRole('button', {name: 'Copied'})).toBeVisible();
  expect(await copies()).toEqual([token]);
  expect(layoutShifts(before, await places(part))).toEqual([]);
  await expect(part.getByRole('button', {name: 'Copy token', exact: true})).toBeVisible();

  await page.evaluate(() => {
    Clipboard.prototype.writeText = () => Promise.reject(new Error('refused'));
  });
  await recordAlerts(page);
  const refused = "Couldn't copy. Select it and copy it yourself.";
  await part.getByRole('button', {name: 'Copy token'}).click();
  await expect(part.getByRole('alert')).toHaveText(refused);
  await part.getByRole('button', {name: 'Copy token'}).click();
  await expect.poll(() => alerts(page)).toEqual([refused, refused]);
  expect(layoutShifts(before, await places(part))).toEqual([]);
});

async function openFailing(page: Page) {
  await openCatalogue(page);
  await sample(page, 'fails-open').click();
  await animationsSettled(layer(page));
  await recordAlerts(page);
  const before = await places(layer(page));
  return async () => expect(layoutShifts(before, await places(layer(page)))).toEqual([]);
}

const bottom = ({y, height}: {y: number; height: number}) => y + height;
const middle = ({y, height}: {y: number; height: number}) => y + height / 2;

for (const [name, viewport, standsAt] of [
  ['phone', PHONE, bottom],
  ['wide', WIDE, middle],
] as const)
  test.describe(`on a ${name} screen`, () => {
    test.use({viewport});

    test('a switch that fails in an open sheet goes back, says it in place, once, and works on the next try', async ({
      page,
    }) => {
      const still = await openFailing(page);

      const hide = layer(page).getByRole('switch', {name: 'Hide from lists'});
      await hide.click();
      await expect(hide).toBeChecked();
      await expect(hide).toHaveAccessibleDescription(/Couldn't save. Try again./);
      await expect(hide).not.toBeChecked();
      await expect(hide).toBeFocused();
      await still();
      await hide.click();
      await expect(hide).toBeChecked();
      await expect(hide).not.toHaveAccessibleDescription(/Couldn't/);
      expect(await alerts(page)).toEqual(["Couldn't save. Try again."]);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

    test('a row that fails in an open sheet says it in place, once, and works on the next try', async ({
      page,
    }) => {
      const still = await openFailing(page);
      const reminder = sample(page, 'fails-row').getByRole('button', {name: 'Reminder'});
      const pickDay = async () => {
        await reminder.click();
        await animationsSettled(layer(page).last());
        await page.locator('[data-option]', {hasText: '3 days before'}).click();
        await expect(reminder).toHaveAccessibleName('Reminder Saving…');
      };
      await pickDay();
      await expect(reminder).toHaveAccessibleName('Reminder 1 day before');
      await expect(reminder).toHaveAccessibleDescription(
        "Couldn't confirm it. Check it before you try again.",
      );
      await expect(reminder).toBeFocused();
      await still();
      await pickDay();
      await expect(reminder).toHaveAccessibleName('Reminder 3 days before');
      await expect(reminder).not.toHaveAccessibleDescription(/Couldn't/);
      expect(await alerts(page)).toEqual(["Couldn't confirm it. Check it before you try again."]);
    });

    test('a field and a button that fail in an open sheet say it in place, once, and work on the next try', async ({
      page,
    }) => {
      const still = await openFailing(page);
      const field = layer(page).getByLabel('Name');
      const save = sample(page, 'fails-name-save');
      await field.fill('Holiday account');
      await save.click();
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      await expect(field).toHaveAccessibleDescription("Can't reach Wisp. Try again in a moment.");
      await expect(field).toHaveValue('Holiday account');
      await expect(save).toHaveAccessibleName('Try again');
      await expect(save).toBeFocused();
      await still();
      await field.press('End');
      await field.pressSequentially('s');
      await expect(field).toHaveAccessibleDescription('Your bank does not see this name.');
      await expect(save).toHaveAccessibleName('Save');
      await still();

      const place = layer(page).getByLabel('Place');
      await place.press('Enter');
      await expect(place).toHaveAccessibleDescription("Couldn't save the place. Try again.");
      await expect(place).toBeFocused();
      await still();
      await page.keyboard.press('End');
      await page.keyboard.type('s');
      await expect(place).not.toHaveAccessibleDescription(/Couldn't/);

      const reconnect = sample(page, 'fails-button');
      await reconnect.click();
      await expect(reconnect).toHaveAccessibleName('Try again');
      await expect(sample(page, 'fails-line').getByRole('alert')).toHaveText(
        'Too many requests. Try again in 45 seconds.',
      );
      await expect(reconnect).toBeFocused();
      await still();
      await reconnect.click();
      await expect(reconnect).toHaveAccessibleName('Reconnect');
      await still();

      expect(await alerts(page)).toEqual([
        "Can't reach Wisp. Try again in a moment.",
        "Couldn't save the place. Try again.",
        'Too many requests. Try again in 45 seconds.',
      ]);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

    test('a sheet closed before the answer says the failure once, as a message', async ({page}) => {
      await openFailing(page);
      const reminder = sample(page, 'fails-row').getByRole('button', {name: 'Reminder'});
      await reminder.click();
      await animationsSettled(layer(page).last());
      await page.locator('[data-option]', {hasText: '3 days before'}).click();
      await expect(reminder).toHaveAccessibleName('Reminder Saving…');
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
      await expect(toasts(page)).toHaveText(
        "Can't reach Wisp, so the change may not be saved. Check it before you try again.",
      );
      await sample(page, 'fails-open').click();
      await sample(page, 'fails-button').click();
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
      await expect(toasts(page)).toHaveText('Too many requestsTry again in 45 seconds.');
      await sample(page, 'fails-open').click();
      await expect(layer(page).getByRole('button', {name: 'Try again'})).toHaveCount(0);
    });

    test('a confirmation that fails says it above its button, keeps what was typed, and closes once it works', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = sample(page, 'confirm-open');
      await opener.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('alertdialog', {name: 'Delete Everyday account?'});
      await animationsSettled(dialog);
      const box = await boxOf(dialog);
      expect(standsAt(box)).toBeCloseTo(standsAt({y: 0, height: viewport.height}), 0);
      await recordAlerts(page);
      await dialog.getByRole('radio', {name: 'Keep accounts and history'}).focus();
      await page.keyboard.press('ArrowDown');
      const choice = dialog.getByRole('radio', {name: 'Delete everything'});
      await expect(choice).toBeChecked();
      const password = dialog.getByLabel('Password', {exact: true});
      await password.fill('example-password');
      const before = await places(dialog);

      await password.press('Enter');
      const confirm = dialog.locator('button[type=submit]');
      await expect(confirm).toHaveAccessibleName('Deleting…');
      await password.press('Enter');
      const other = await boxOf(dialog.getByRole('radio', {name: 'Keep accounts and history'}));
      await page.mouse.click(other.x + 40, other.y + other.height / 2);
      await expect(choice).toBeChecked();
      await expect(confirm).toHaveAccessibleName('Try again');
      expect(await alerts(page)).toEqual(["Couldn't delete Everyday account. Try again."]);
      await expect(password).toHaveValue('example-password');
      expect(layoutShifts(before, await places(dialog))).toEqual([]);
      await expect(sample(page, 'confirm-sent')).toHaveText('Sent 1 times');

      await tabTo(confirm);
      await page.keyboard.press('Enter');
      await expect(confirm).toHaveAccessibleName('Deleting…');
      await expect(confirm).toBeFocused();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(page.getByText('Everyday account deleted')).toBeVisible();
      await expect(sample(page, 'confirm-sent')).toHaveText('Sent 2 times');

      await opener.click();
      await expect(password).toHaveValue('');
    });

    test('a third action that fails says it in the same place and moves nothing', async ({
      page,
    }) => {
      await openCatalogue(page);
      await sample(page, 'confirm-open').click();
      const dialog = page.getByRole('alertdialog', {name: 'Delete Everyday account?'});
      await animationsSettled(dialog);
      const password = dialog.getByLabel('Password', {exact: true});
      const before = await places(dialog);
      await dialog.getByRole('button', {name: 'Hide it instead'}).click();
      await expect(dialog.getByRole('button', {name: 'Hiding…'})).toBeVisible();
      await password.press('Enter');
      await expect(dialog.getByRole('button', {name: 'Try again'})).toBeVisible();
      await expect(dialog.getByRole('alert').last()).toHaveText(
        "Couldn't hide Everyday account. Try again.",
      );
      expect(layoutShifts(before, await places(dialog))).toEqual([]);
      await expect(sample(page, 'confirm-sent')).toHaveText('Sent 0 times');
    });

    for (const [way, leave] of [
      ['Escape', (page: Page) => page.keyboard.press('Escape')],
      [
        'Cancel',
        (page: Page) => page.getByRole('alertdialog').getByRole('button', {name: 'Cancel'}).click(),
      ],
      ['a press outside', (page: Page) => page.mouse.click(5, 5)],
    ] as const)
      test(`a confirmation closed by ${way} does nothing; closed while it runs, its failure comes once as a message`, async ({
        page,
      }) => {
        await openCatalogue(page);
        const opener = sample(page, 'confirm-open');
        await opener.click();
        const dialog = page.getByRole('alertdialog', {name: 'Delete Everyday account?'});
        await animationsSettled(dialog);
        await leave(page);
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
        await expect(sample(page, 'confirm-sent')).toHaveText('Sent 0 times');

        await opener.click();
        await animationsSettled(dialog);
        await dialog.getByRole('button', {name: 'Delete account'}).click();
        await leave(page);
        await expect(dialog).toHaveCount(0);
        await expect(toasts(page)).toHaveText("Couldn't delete Everyday account. Try again.");
        await opener.click();
        await expect(dialog.getByRole('button', {name: 'Delete account'})).toBeVisible();
        await expect(dialog.getByRole('alert')).toHaveText('');
      });

    test('a confirmation can call Cancel something else while it runs, keep itself open, or wait for something', async ({
      page,
    }) => {
      await openCatalogue(page);
      await sample(page, 'revoke-open').click();
      const revoke = page.getByRole('alertdialog', {name: 'Delete Example token?'});
      await animationsSettled(revoke);
      const sizeOf = async (name: string) => {
        const {y, width, height} = await boxOf(revoke.getByRole('button', {name}));
        return {y, width, height};
      };
      expect(await sizeOf('Cancel')).toEqual(await sizeOf('Delete token'));
      const before = await places(revoke);
      await revoke.getByRole('button', {name: 'Delete token'}).click();
      await expect(revoke.getByRole('button', {name: 'Close'})).toBeVisible();
      expect(layoutShifts(before, await places(revoke))).toEqual([]);
      await expect(revoke.getByRole('button', {name: 'Cancel'})).toBeVisible();
      await page.keyboard.press('Escape');

      await sample(page, 'locked-open').click();
      const locked = page.getByRole('alertdialog', {name: 'Turn on two-factor?'});
      await animationsSettled(locked);
      await locked.getByRole('button', {name: 'Turn on'}).click();
      await page.keyboard.press('Escape');
      await expect(locked).not.toHaveAttribute('data-closed');
      await expect(locked.getByRole('button', {name: 'Turning on…'})).toBeVisible();
      await expect(locked).toHaveCount(0);

      await sample(page, 'blocked-open').click();
      const blocked = page.getByRole('alertdialog', {name: 'Remove Example Bank?'});
      await expect(blocked.getByRole('button', {name: 'Remove bank'})).toBeDisabled();
      await expect(blocked).toHaveAccessibleDescription(/Wait until it finishes/);
      await blocked.getByRole('button', {name: 'Cancel'}).click();
      await expect(blocked).toHaveCount(0);
    });

    test('a select opens by its label, and by keyboard on the chosen option, moves with the arrows and keeps focus', async ({
      page,
    }) => {
      await openCatalogue(page);
      const part = sample(page, 'select-field');
      const field = part.getByRole('button', {name: 'Works for'});
      const option = (label: string) => layer(page).locator('[data-option]', {hasText: label});
      await expect(field).toHaveAccessibleName('Works for 90 days');
      await part.getByText('Works for', {exact: true}).click();
      await expect(option('90 days')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
      await field.focus();
      await page.keyboard.press('Enter');
      await expect(option('90 days')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(option('1 year')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
      await expect(field).toHaveAccessibleName('Works for 90 days');
      await expect(field).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(option('90 days')).toBeFocused();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await expect(layer(page)).toHaveCount(0);
      await expect(field).toHaveAccessibleName('Works for Until you delete it');
      await expect(field).toBeFocused();
    });

    test('a long select shows the chosen option without opening the keyboard, searches, and says it saves', async ({
      page,
    }) => {
      await openCatalogue(page);
      const part = sample(page, 'select-field-long');
      const field = part.getByRole('button', {name: 'Main currency'});
      const before = await places(part);
      await field.focus();
      await page.keyboard.press('Enter');
      await animationsSettled(layer(page));
      const search = layer(page).getByRole('combobox');
      await expect(search).not.toBeFocused();
      await expect(layer(page).getByRole('option', {selected: true})).toBeInViewport({ratio: 1});
      const groups = layer(page).getByRole('listbox').getByRole('group');
      await expect(groups).toHaveCount(2);
      await expect(groups.first()).toHaveAccessibleName('Your accounts');
      const open = await boxOf(layer(page));

      await search.fill('zzz');
      await expect(layer(page).getByText('No currency called "zzz"')).toBeVisible();
      expect((await boxOf(layer(page))).height).toBeCloseTo(open.height, 0);
      await page.keyboard.press('Escape');
      await expect(search).toHaveValue('');
      await expect(layer(page)).toBeVisible();
      await search.fill('dollar');
      await layer(page).getByRole('button', {name: 'Clear search'}).click();
      await expect(search).toHaveValue('');
      await expect(search).toBeFocused();
      await search.fill('dollar');
      await layer(page).getByRole('option', {name: 'USD US Dollar', exact: true}).click();

      await expect(field).toHaveAccessibleName('Main currency Saving…');
      expect(layoutShifts(before, await places(part))).toEqual([]);
      await expect(field).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(layer(page)).toHaveCount(0);
      await expect(field).toHaveAccessibleName('Main currency USD');
      await expect(field).toBeFocused();
    });

    test('Escape in a picker opened from a sheet closes only the picker', async ({page}) => {
      await openCatalogue(page);
      await sample(page, 'fails-open').click();
      const sheet = page.getByRole('dialog', {name: 'Account'});
      for (const row of ['fails-row', 'sheet-currency']) {
        const field = sample(page, row).getByRole('button');
        await field.click();
        await expect(layer(page)).toHaveCount(2);
        await animationsSettled(layer(page).last());
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(1);
        await expect(sheet).toBeVisible();
        await expect(field).toBeFocused();
      }
    });

    test('a select whose list loads, fails or is empty says so', async ({page}) => {
      await openCatalogue(page);
      for (const [name, says] of [
        ['select-field-loading', 'Loading banks'],
        ['select-field-failed', "Couldn't load the banks"],
        ['select-field-offline', "Couldn't load the banks"],
        ['select-field-none', 'No other tags yet'],
      ]) {
        await sample(page, name).getByRole('button').click();
        await expect(layer(page).getByText(says).first()).toBeAttached();
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
      }
    });
  });

test('a message above a button moves nothing on one line, and moves the button once when it needs two', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openCatalogue(page);
  const show = sample(page, 'form-message-show');
  const before = await places(show);
  await show.click();
  const message = sample(page, 'form-message');
  await expect(message.getByRole('alert')).toContainText('The email or password is wrong.');
  expect(layoutShifts(before, await places(show))).toEqual([]);
  const {height} = await boxOf(message);
  await show.click();
  await expect(message.getByRole('alert')).toContainText("Couldn't log in.");
  expect((await boxOf(message)).height - height).toBeCloseTo(11.6, 0);
});

test.describe('by touch', () => {
  test.use({viewport: PHONE, hasTouch: true, isMobile: true});

  test('choosing another option changes the value; the current one just closes the sheet', async ({
    page,
  }) => {
    await openCatalogue(page);
    const field = sample(page, 'select-text').getByRole('button', {name: 'Reminder'});
    await field.tap();
    await layer(page).getByRole('button', {name: '1 day before'}).tap();
    await expect(layer(page)).toHaveCount(0);
    await field.tap();
    await layer(page).getByRole('button', {name: '3 days before'}).tap();
    await expect(field).toHaveAccessibleName('Reminder 3 days before');
  });

  test('the current option of a long list just closes the sheet', async ({page}) => {
    await openCatalogue(page);
    await sample(page, 'select-field-long').getByRole('button').tap();
    await layer(page).getByRole('option', {selected: true}).tap();
    await expect(layer(page)).toHaveCount(0);
  });
});

for (const width of [320, 330])
  test(`too many requests in a sheet move nothing at ${width}px and 150% text, nor does saving`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await openCatalogue(page);
    await atLargeText(page, async () => {
      await sample(page, 'limited-open').click();
      await animationsSettled(layer(page));
      const sheet = layer(page).first();
      const before = await places(sheet);
      const still = async () => expect(layoutShifts(before, await places(sheet))).toEqual([]);
      const reminder = sample(page, 'fails-row').getByRole('button', {name: 'Reminder'});
      await reminder.click();
      await animationsSettled(layer(page).last());
      await page.locator('[data-option]', {hasText: '3 days before'}).click();
      await expect(reminder).toHaveAccessibleName('Reminder Saving…');
      await still();
      await sample(page, 'fails-name-save').click();
      await layer(page).getByLabel('Place').press('Enter');
      await sample(page, 'fails-button').click();
      const wait = 'Too many requests. Try again in 59 minutes.';
      await expect(reminder).toHaveAccessibleDescription(wait);
      await expect(layer(page).getByLabel('Name')).toHaveAccessibleDescription(wait);
      await expect(layer(page).getByLabel('Place')).toHaveAccessibleDescription(wait);
      await expect(sample(page, 'fails-line').getByRole('alert')).toHaveText(wait);
      await still();
    });
  });

test('a short value and two dates are shown whole at 320px and a failure keeps its icon beside its first word and its lines under each other, also at 150% text', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openCatalogue(page);
  const value = sample(page, 'select-text-shown').getByText('Different days', {exact: true});
  const range = sample(page, 'date-range-wrong');
  const shownFailure = sample(page, 'select-text-shown').getByRole('alert');
  const iconBesideWord = () =>
    shownFailure.evaluate((alert) => {
      const icon = alert.querySelector('svg')!.getBoundingClientRect();
      const word = document.createRange();
      const words = alert.querySelector('svg')!.nextSibling!;
      word.setStart(words, 0);
      word.setEnd(words, words.textContent!.indexOf(' '));
      const text = word.getBoundingClientRect();
      const all = document.createRange();
      all.selectNodeContents(words);
      const starts = [...all.getClientRects()].map(({left}) => Math.round(left - text.left));
      return {
        isBeside: text.left >= icon.right && text.top < icon.bottom,
        starts: [...new Set(starts)],
      };
    });
  const check = async () => {
    expect(await iconBesideWord()).toEqual({isBeside: true, starts: [0]});
    const [shown, needed] = await value.evaluate((one) => [one.clientWidth, one.scrollWidth]);
    expect(shown).toBeGreaterThanOrEqual(needed);
    const [from, to] = [await boxOf(range.getByLabel('From')), await boxOf(range.getByLabel('To'))];
    expect(to.y).toBeGreaterThan(from.y + from.height);
    expect(to.width).toBe(from.width);
  };
  await check();
  await atLargeText(page, check);
  await page.setViewportSize({width: 390, height: 844});
  const [from, to] = [await boxOf(range.getByLabel('From')), await boxOf(range.getByLabel('To'))];
  expect(to.y).toBe(from.y);
});

test('a label beside an action stays on one line, close to its field', async ({page}) => {
  await page.setViewportSize(PHONE);
  await openCatalogue(page);
  const part = sample(page, 'password-action');
  const label = part.getByText('Password', {exact: true});
  const gaps = async () => {
    const [field, action, name] = await Promise.all([
      boxOf(part.locator('[data-field]')),
      boxOf(part.getByRole('link', {name: 'Forgot your password?'})),
      boxOf(label),
    ]);
    expect(field.y - bottom(action)).toBeLessThanOrEqual(1);
    expect(name.y - (await boxOf(part)).y).toBeLessThanOrEqual(action.height - name.height);
    return name.height;
  };
  const line = await gaps();
  await atLargeText(page, async () => expect(await gaps()).toBeLessThan(line * 2));
});

test('a problem beside an action takes the label place when it fits, and goes under the field when not', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openCatalogue(page);
  const fieldTop = async (part: Locator) =>
    (await boxOf(part.locator('[data-field]'))).y - (await boxOf(part)).y;
  const rest = await fieldTop(sample(page, 'password-action'));
  for (const [name, isUnder] of [
    ['password-action-short', false],
    ['password-action-long', true],
  ] as const) {
    const part = sample(page, name);
    const problem = part.locator('[role=alert]:not(:empty)');
    const field = await boxOf(part.locator('[data-field]'));
    expect((await boxOf(problem)).y > field.y, name).toBe(isUnder);
    expect(await fieldTop(part), name).toBeCloseTo(rest, 0);
    await expect(part.getByLabel('Password', {exact: true})).toHaveAccessibleDescription(
      (await problem.textContent())!,
    );
  }
});

test('a confirmation stays above the on-screen keyboard, its field and buttons in reach', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page);
  await sample(page, 'confirm-open').click();
  const dialog = page.getByRole('alertdialog', {name: 'Delete Everyday account?'});
  await animationsSettled(dialog);
  const password = dialog.getByLabel('Password', {exact: true});
  await password.focus();
  await page.evaluate(() => {
    Object.defineProperty(VisualViewport.prototype, 'height', {get: () => 420});
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect.poll(async () => bottom(await boxOf(dialog))).toBe(420);
  expect((await boxOf(dialog)).y).toBeGreaterThanOrEqual(0);
  await expect(password).toBeInViewport({ratio: 1});
  expect(bottom(await boxOf(password))).toBeLessThanOrEqual(420);
  await tabTo(dialog.locator('button[type=submit]'));
  expect(bottom(await boxOf(dialog.locator('button[type=submit]')))).toBeLessThanOrEqual(420);
});

const outside = (part: Locator) =>
  part.evaluate((element) => {
    const {left, right} = element.getBoundingClientRect();
    return [...element.querySelectorAll('button, input, label, p, h2, [data-field]')]
      .filter((one) => {
        const box = one.getBoundingClientRect();
        return box.width > 0 && (box.left < left || box.right > right);
      })
      .map((one) => `${one.tagName} ${one.textContent}`);
  });

for (const [width, text, at] of [
  [260, atUsualText, 'usual'],
  [320, atLargeText, '150%'],
  [390, atLargeText, '150%'],
  [1000, atLargeText, '150%'],
] as const)
  for (const [opener, last] of [
    ['fails-open', 'Reconnect'],
    ['confirm-open', 'Hide it instead'],
  ])
    test(`at ${width}px and ${at} text everything in the layer of ${opener} fits`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 640});
      await openCatalogue(page);
      await text(page, async () => {
        await sample(page, opener).click();
        await animationsSettled(layer(page));
        const button = layer(page).getByRole('button', {name: last});
        await button.focus();
        await expect(button).toBeInViewport();
        expect(await outside(layer(page))).toEqual([]);
      });
    });

for (const opener of ['fails-open', 'confirm-open', 'failed-confirm-open'])
  test(`the layer of ${opener} meets WCAG 2.2 AA`, async ({page}) => {
    await page.setViewportSize(PHONE);
    await openCatalogue(page);
    await sample(page, opener).click();
    await animationsSettled(layer(page));
    await expectAccessible(page);
  });

for (const width of [1000, 1440])
  test(`a list opened from a field is as wide as the field, below and above it, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page);
    for (const [name, block] of [
      ['', 'start'],
      ['-long', 'end'],
    ] as const) {
      const field = sample(page, `select-field${name}`).getByRole('button').first();
      await field.evaluate((element, place) => element.scrollIntoView({block: place}), block);
      const {x, y, width: wide} = await boxOf(field);
      await field.click();
      await animationsSettled(layer(page));
      const list = await boxOf(layer(page));
      expect(list.y > y, block).toBe(block === 'start');
      expect(list.x, block).toBeCloseTo(x, 0);
      expect(list.width, block).toBeCloseTo(wide, 0);
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
    }
  });
