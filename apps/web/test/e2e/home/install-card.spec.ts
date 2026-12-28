import type {Locator, Page} from '@playwright/test';
import type {BankConnectionAspsp} from '@wisp/contracts';

import {HOME_NOW, homeBankData} from '../../data/home-bank-data.data';
import {expect, home, settingsDialog, sidebar, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {installPrompts, offerInstall} from '../../utils/install-offer';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
  outside,
} from '../../utils/layout';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36';

const ANDROID_EDGE =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36 EdgA/150.0.0.0';
const SAMSUNG_INTERNET =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36';

const STEPS = 'Add Wisp to your Home Screen';

const needRows = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region', {name: 'Needs you', exact: true})
    .getByRole('listitem');

async function expectStepsWhole(page: Page, steps: Locator) {
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height: 844});
    const whole = async () => {
      await animationsSettled(steps);
      await expectNoHorizontalOverflow(page);
      expect(await outside(steps, 'li span, p'), `${width}px`).toEqual([]);
    };
    await whole();
    await atLargeText(page, whole);
  }
}

test.beforeEach(async ({page, bankData}) => {
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
});

test.describe('Installing Wisp on an iPhone', () => {
  test.use({
    timezoneId: 'Europe/Amsterdam',
    userAgent: IPHONE_SAFARI,
    viewport: {width: 390, height: 844},
  });

  test("Home offers it once, last under Needs you, with the browser's steps, and Close hides it for good", async ({
    page,
  }) => {
    await page.goto('/');

    const rows = needRows(page);
    await expect(rows.first()).toContainText('3 uncategorized');
    const card = rows.nth(1);
    await expect(card).toContainText('Add Wisp to your Home Screen');
    await card.getByRole('button', {name: 'Add'}).click();
    const steps = page.getByRole('dialog', {name: STEPS});
    await expect(steps.getByRole('listitem')).toHaveText([
      "1Tap Share. If you don't see it, tap the three dots beside the address first.",
      "2Tap Add to Home Screen. If it isn't there, tap View More.",
      '3Keep Open as Web App on and tap Add.',
    ]);
    await expect(steps).toContainText('Opened from another app? Open it in Safari first.');
    await expectStepsWhole(page, steps);
    await steps.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(steps).toBeHidden();
    await expect(card.getByRole('button', {name: 'Add'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(steps).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(steps).toBeHidden();
    await expect(card.getByRole('button', {name: 'Add'})).toBeFocused();
    await expect(card).toContainText('Add Wisp to your Home Screen');

    await card.getByRole('button', {name: 'Close'}).press('Enter');
    await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
    await page.reload();
    await expect(rows.first()).toContainText('3 uncategorized');
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
  });

  test('Appearance opens the steps over Settings, and closing them any way leaves Settings open', async ({
    page,
  }) => {
    await page.goto('/settings/appearance');
    const install = page.getByRole('button', {name: 'Install Wisp'});
    const steps = page.getByRole('dialog', {name: STEPS});
    for (const close of [
      () => steps.getByRole('button', {name: 'Close', exact: true}).click(),
      () => page.keyboard.press('Escape'),
    ]) {
      await install.click();
      await expect(steps.getByRole('listitem')).toHaveCount(3);
      await expect(steps.getByRole('heading')).toBeFocused();
      await close();
      await expect(steps).toBeHidden();
      await expect(install).toBeFocused();
      await expect(settingsDialog(page).root).toBeVisible();
    }

    await page.setViewportSize({width: 820, height: 1180});
    await install.click();
    await expect(steps).toHaveAttribute('data-layer', 'sheet');
    await steps.evaluate((sheet) => {
      const clear = document.createElement('button');
      clear.textContent = 'Clear search';
      clear.addEventListener('click', () => clear.remove());
      sheet.append(clear);
    });
    const clear = steps.getByRole('button', {name: 'Clear search'});
    await clear.click();
    await expect(clear).toHaveCount(0);
    await nextFrames(page);
    await animationsSettled(steps);
    await expect(steps).toBeVisible();
    await page.mouse.click(410, 8);
    await expect(steps).toBeHidden();
    await expect(settingsDialog(page).root).toBeVisible();

    await page.setViewportSize({width: 1180, height: 820});
    // Base UI: hides the page behind an open layer from assistive technology.
    const behind = (role: 'navigation' | 'button' | 'heading', name: string) =>
      settingsDialog(page).root.getByRole(role, {name, includeHidden: true});
    const places = async () => ({
      sections: await boxOf(behind('navigation', 'Settings sections')),
      install: await boxOf(behind('button', 'Install Wisp')),
    });
    const before = await places();
    await install.click();
    await expect(steps).toBeVisible();
    expect(layoutShifts(before, await places())).toEqual([]);
    const heading = await boxOf(behind('heading', 'Appearance'));
    await page.mouse.click(heading.x + 5, heading.y + 5);
    await expect(steps).toBeHidden();
    await expect(install).toBeFocused();
    await install.click();
    await expect(steps.getByRole('listitem')).toHaveCount(3);
    await expect(page).toHaveURL(/\/settings\/appearance$/);
  });

  test('Closing it in another tab of the browser hides it here too, also while this tab was on another page', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(needRows(page).nth(1)).toContainText('Add Wisp to your Home Screen');

    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', []);
    await home(page).phoneBalance.click();
    await expect(page).toHaveURL(/\/accounts$/);
    await page.evaluate(() => localStorage.setItem('wisp-install-card-dismissed', '1'));
    await sidebar(page).link('Home').click();
    await expect(needRows(page).first()).toContainText('3 uncategorized');
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem('wisp-install-card-dismissed'));
    await page.reload();
    await expect(needRows(page).nth(1)).toContainText('Add Wisp to your Home Screen');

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
    timezoneId: 'Europe/Amsterdam',
    userAgent: ANDROID_CHROME,
    viewport: {width: 390, height: 844},
  });

  test("without the browser's offer Add opens the steps, and an offer that arrives leaves them open", async ({
    page,
  }) => {
    await page.goto('/');
    const add = needRows(page).nth(1).getByRole('button', {name: 'Add'});
    await add.click();
    const steps = page.getByRole('dialog', {name: STEPS});
    await expect(steps.getByRole('listitem')).toHaveText([
      "1Open the browser's menu .",
      '2Tap Install and create shortcut.',
      '3Tap Install.',
    ]);
    await expectStepsWhole(page, steps);

    await page.evaluate(() => {
      const event = Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
        prompt: () => {
          document.title = 'Install dialog';
          return Promise.resolve();
        },
        userChoice: Promise.resolve({outcome: 'dismissed'}),
      });
      window.dispatchEvent(event);
    });
    await nextFrames(page);
    await expect(steps).toBeVisible();
    await steps.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(steps).toBeHidden();

    await add.click();
    await expect(page).toHaveTitle('Install dialog');
    await expect(steps).toBeHidden();
    await add.click();
    await expect(steps).toBeVisible();
  });

  test("Add opens Chrome's own install prompt, once the browser offers one", async ({page}) => {
    await offerInstall(page);
    await page.goto('/');

    const card = needRows(page).nth(1);
    await expect(card).toContainText('Add Wisp to your Home Screen');
    await card.getByRole('button', {name: 'Add'}).click();
    await expect.poll(() => installPrompts(page)).toEqual(['prompt']);
    // Chrome: its prompt opens once per event.
    await expect(page.getByText('Add Wisp to your Home Screen')).toHaveCount(0);
  });
});

test.describe('Installing Wisp from Samsung Internet', () => {
  test.use({
    timezoneId: 'Europe/Amsterdam',
    userAgent: SAMSUNG_INTERNET,
    viewport: {width: 390, height: 844},
  });

  test('Add points to Chrome, also when the browser offers to install', async ({page}) => {
    await offerInstall(page);
    await page.goto('/');

    await needRows(page).nth(1).getByRole('button', {name: 'Add'}).click();
    await expect(page.getByRole('dialog', {name: STEPS})).toContainText(
      'Open Wisp in Chrome instead, log in there and install it.',
    );
    expect(await installPrompts(page)).toEqual([]);
  });
});

test.describe('Adding Wisp from an Android browser that may only make a shortcut', () => {
  test.use({
    timezoneId: 'Europe/Amsterdam',
    userAgent: ANDROID_EDGE,
    viewport: {width: 390, height: 844},
  });

  test('Home and the steps promise its own icon and nothing about the address bar', async ({
    page,
  }) => {
    await page.goto('/');
    const card = needRows(page).nth(1);
    await expect(card).toContainText('Opens from its own icon');
    await card.getByRole('button', {name: 'Add'}).click();
    await expect(page.getByRole('dialog', {name: STEPS}).getByRole('listitem')).toHaveCount(2);
    await expect(page.getByText(/address bar/)).toHaveCount(0);
  });
});
