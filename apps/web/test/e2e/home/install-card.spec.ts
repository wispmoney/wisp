import type {Page} from '@playwright/test';

import {mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {mockJson} from '../../utils/api-mocks';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const needRows = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region', {name: 'Needs you', exact: true})
    .getByRole('listitem');

test.describe('Installing Wisp on an iPhone', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    timezoneId: 'Europe/Amsterdam',
    userAgent: IPHONE_SAFARI,
    viewport: {width: 390, height: 844},
  });

  test("Home offers it once, last under Needs you, with the browser's steps, Close hides it for good, and Appearance still offers it", async ({
    page,
  }) => {
    await mockSyntheticHome(page);
    await page.goto('/');

    const rows = needRows(page);
    await expect(rows.first()).toContainText('3 uncategorized');
    const card = rows.nth(1);
    await expect(card).toContainText('Add Wisp to your Home Screen');
    await card.getByRole('button', {name: 'Add'}).click();
    const steps = page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'});
    await expect(steps.getByRole('listitem')).toHaveText([
      /^1Tap Share in the browser's toolbar$/,
      /^2Scroll and tap Add to Home Screen$/,
      /^3Tap Add\.$/,
    ]);
    await steps.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(steps).toBeHidden();
    await expect(card.getByRole('button', {name: 'Add'})).toBeFocused();
    await expect(card).toContainText('Add Wisp to your Home Screen');

    await card.getByRole('button', {name: 'Close'}).click();
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
    await page.reload();
    await expect(rows.first()).toContainText('3 uncategorized');
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);

    await page.goto('/settings/appearance');
    await page.getByRole('button', {name: 'Install Wisp'}).click();
    await expect(page.getByRole('dialog', {name: 'Add Wisp to your Home Screen'})).toBeVisible();
  });

  test('Closing it in another tab of the browser hides it here too, also while this tab was on another page', async ({
    page,
  }) => {
    await mockSyntheticHome(page);
    await page.goto('/');
    await expect(needRows(page).nth(1)).toContainText('Add Wisp to your Home Screen');

    await mockJson(page, '**/bank-connections/aspsps', []);
    await new HomePage(page).balance.click();
    await expect(page).toHaveURL(/\/accounts$/);
    await page.evaluate(() => localStorage.setItem('wisp-install-card-dismissed', '1'));
    await page.getByTestId('app-nav').getByRole('link', {name: 'Home'}).click();
    await expect(needRows(page).first()).toContainText('3 uncategorized');
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem('wisp-install-card-dismissed'));
    await page.reload();
    await expect(needRows(page).nth(1)).toContainText('Add Wisp to your Home Screen');

    // What another tab's Close does to this one: it saves the dismissal, and this tab hears of it.
    await page.evaluate(() => {
      localStorage.setItem('wisp-install-card-dismissed', '1');
      window.dispatchEvent(
        new StorageEvent('storage', {key: 'wisp-install-card-dismissed', newValue: '1'}),
      );
    });
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
  });

  test('neither Home nor Appearance offers it when Wisp runs from the Home Screen', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', {value: true});
    });
    await mockSyntheticHome(page);
    await page.goto('/');
    await expect(needRows(page).first()).toContainText('3 uncategorized');
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);

    await page.goto('/settings/appearance');
    await expect(page.getByRole('radio', {name: 'System'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Install Wisp'})).toHaveCount(0);
  });
});

test.describe('Installing Wisp on Android', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    timezoneId: 'Europe/Amsterdam',
    userAgent: ANDROID_CHROME,
    viewport: {width: 390, height: 844},
  });

  test("Add opens Chrome's own install prompt, once the browser offers one", async ({page}) => {
    // Chrome's install event, as it fires shortly after the page loads; `prompt` records that it was opened.
    await page.addInitScript(() => {
      const prompts: string[] = [];
      (window as unknown as {installPrompts: string[]}).installPrompts = prompts;
      window.addEventListener('load', () => {
        const event = Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
          prompt: () => {
            prompts.push('prompt');
            return Promise.resolve();
          },
          userChoice: Promise.resolve({outcome: 'accepted'}),
        });
        window.dispatchEvent(event);
      });
    });
    await mockSyntheticHome(page);
    await page.goto('/');

    const card = needRows(page).nth(1);
    await expect(card).toContainText('Add Wisp to your Home Screen');
    await card.getByRole('button', {name: 'Add'}).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as {installPrompts: string[]}).installPrompts),
      )
      .toEqual(['prompt']);
    // Chrome's prompt opens once per event, so the card goes with it.
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
  });
});
