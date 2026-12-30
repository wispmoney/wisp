import type {Page} from '@playwright/test';

import {expect, preferencesSettings, settingsDialog, statementImport, test} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';
import {camt053, statementFile} from '../../utils/statement-files';
import {openFirstDetails, setInTotals} from '../../utils/transaction-details';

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
    await page.goto('/settings/preferences');
    await expect(vibration(page)).not.toBeChecked();
    await preferencesSettings(page).chooseTimeZone('Lisbon', 'Europe/Lisbon');
    await expect(preferencesSettings(page).timeZone).toContainText('Europe/Lisbon');
    expect(await pulses()).toBe(0);

    await page.goto('/settings/preferences');
    await vibration(page).tap();
    await expect(vibration(page)).toBeChecked();
    expect(await pulses()).toBe(1);
    await page.reload();
    await expect(vibration(page)).toBeChecked();
    await page.getByRole('radio', {name: 'Dark'}).tap();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await pulses()).toBe(0);

    await page.goto('/settings/preferences');
    await preferencesSettings(page).chooseTimeZone('Madrid', 'Europe/Madrid');
    await expect(preferencesSettings(page).timeZone).toContainText('Europe/Madrid');
    expect(await pulses()).toBe(1);

    await errorReply(page, '**/accounts/me', {method: 'PATCH'});
    await preferencesSettings(page).chooseTimeZone('Oslo', 'Europe/Oslo');
    await expect(page.getByText("Couldn't save your time zone. Try again.")).toBeVisible();
    expect(await pulses()).toBe(0);

    await page.goto('/settings/preferences');
    await vibration(page).tap();
    await expect(vibration(page)).not.toBeChecked();
    expect(await pulses()).toBe(0);
  });

  test('a choice that sends two writes gives one pulse, and an import that names its accounts gives none', async ({
    page,
    bankData,
  }) => {
    const pulses = await recordPulses(page);
    await bankData({
      accounts: [
        {
          transactions: [
            {
              amount: '-12.40',
              bookingDate: '2026-08-24',
              description: 'Example Bookshop',
              counterpartyName: 'Example Bookshop',
              leftOutOfTotals: true,
            },
          ],
        },
      ],
    });
    await page.goto('/settings/preferences');
    await vibration(page).tap();
    await openFirstDetails(page);
    await pulses();
    await setInTotals(page, 'Own transfer');
    expect(await pulses()).toBe(1);

    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile(
        'a.xml',
        camt053({entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Shop'}]}),
      ),
    ]);
    await files.sheet.getByRole('textbox', {name: 'Account name'}).fill('Example account');
    const renamed = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' && response.url().includes('/accounts/'),
    );
    await files.confirm();
    await renamed;
    await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    expect(await pulses()).toBe(0);
  });

  test('a device that refuses to vibrate still saves', async ({page, freshAccount: _account}) => {
    const pulses = await recordPulses(page, 'refuses');
    await page.goto('/settings/preferences');
    await vibration(page).tap();
    await expect(vibration(page)).toBeChecked();
    await page.goto('/settings/preferences');
    await preferencesSettings(page).chooseTimeZone('Lisbon', 'Europe/Lisbon');
    await expect(preferencesSettings(page).timeZone).toContainText('Europe/Lisbon');
    expect(await pulses()).toBe(1);
  });

  test('is off with the reason while the device reduces motion', async ({
    page,
    freshAccount: _account,
  }) => {
    await recordPulses(page);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.goto('/settings/preferences');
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
    await page.goto('/settings/preferences');
    await expect(settingsDialog(page).root.getByRole('radio', {name: 'System'})).toBeVisible();
    await expect(vibration(page)).toHaveCount(0);
  });
});

test('a desktop has no vibration setting', async ({page, freshAccount: _account}) => {
  await recordPulses(page);
  await page.goto('/settings/preferences');
  await expect(settingsDialog(page).root.getByRole('radio', {name: 'System'})).toBeVisible();
  await expect(vibration(page)).toHaveCount(0);
});
