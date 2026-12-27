import type {Page} from '@playwright/test';

import {expect, profileSettings, settingsDialog, test} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';

async function recordPulses(page: Page, answer: 'vibrates' | 'refuses' = 'vibrates') {
  await page.addInitScript((mode) => {
    const pulses: unknown[] = [];
    Object.assign(window, {pulses});
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (pattern: unknown) => {
        pulses.push(pattern);
        if (mode === 'refuses') throw new Error('Vibration refused');
        return true;
      },
    });
  }, answer);
  return () => page.evaluate(() => (Reflect.get(window, 'pulses') as unknown[]).splice(0).length);
}

const vibration = (page: Page) => page.getByRole('switch', {name: 'Vibration'});

test.describe('on a phone that can vibrate', () => {
  test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});

  test('is off until turned on, then marks each saved change once, but no choice and no failed save', async ({
    page,
    freshAccount: _account,
  }) => {
    const pulses = await recordPulses(page);
    await page.goto('/settings/appearance');
    await expect(vibration(page)).not.toBeChecked();
    await page.goto('/settings/profile');
    await profileSettings(page).chooseTimeZone('Lisbon', 'Europe/Lisbon');
    await expect(profileSettings(page).timeZone).toContainText('Europe/Lisbon');
    expect(await pulses()).toBe(0);

    await page.goto('/settings/appearance');
    await vibration(page).tap();
    await expect(vibration(page)).toBeChecked();
    expect(await pulses()).toBe(1);
    await page.reload();
    await expect(vibration(page)).toBeChecked();
    await page.getByRole('radio', {name: 'Dark'}).tap();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await pulses()).toBe(0);

    await page.goto('/settings/profile');
    await profileSettings(page).chooseTimeZone('Madrid', 'Europe/Madrid');
    await expect(profileSettings(page).timeZone).toContainText('Europe/Madrid');
    expect(await pulses()).toBe(1);

    await errorReply(page, '**/accounts/me', {method: 'PATCH'});
    await profileSettings(page).chooseTimeZone('Oslo', 'Europe/Oslo');
    await expect(page.getByText("Couldn't save your time zone. Try again.")).toBeVisible();
    expect(await pulses()).toBe(0);

    await page.goto('/settings/appearance');
    await vibration(page).tap();
    await expect(vibration(page)).not.toBeChecked();
    expect(await pulses()).toBe(0);
  });

  test('a device that refuses to vibrate still saves', async ({page, freshAccount: _account}) => {
    const pulses = await recordPulses(page, 'refuses');
    await page.goto('/settings/appearance');
    await vibration(page).tap();
    await expect(vibration(page)).toBeChecked();
    await page.goto('/settings/profile');
    await profileSettings(page).chooseTimeZone('Lisbon', 'Europe/Lisbon');
    await expect(profileSettings(page).timeZone).toContainText('Europe/Lisbon');
    expect(await pulses()).toBe(1);
  });

  test('is off with the reason while the device reduces motion', async ({
    page,
    freshAccount: _account,
  }) => {
    await recordPulses(page);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.goto('/settings/appearance');
    await expect(vibration(page)).toBeDisabled();
    await expect(vibration(page)).toHaveAccessibleDescription(
      'Off because your device reduces motion.',
    );
  });

  test('a phone that cannot vibrate has no such setting', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'vibrate', {configurable: true, value: undefined}),
    );
    await page.goto('/settings/appearance');
    await expect(settingsDialog(page).root.getByRole('radio', {name: 'System'})).toBeVisible();
    await expect(vibration(page)).toHaveCount(0);
  });
});

test('a desktop has no vibration setting', async ({page, freshAccount: _account}) => {
  await recordPulses(page);
  await page.goto('/settings/appearance');
  await expect(settingsDialog(page).root.getByRole('radio', {name: 'System'})).toBeVisible();
  await expect(vibration(page)).toHaveCount(0);
});
