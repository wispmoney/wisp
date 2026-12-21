import type {Locator, Page} from '@playwright/test';

import {
  accountDeletion,
  expect,
  home,
  profileSettings,
  securitySettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {slowReplies} from '../../utils/api-mocks';
import {animationsSettled, boxOf, effectiveOpacity, pageScroller} from '../../utils/layout';

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({freshAccount: _account}) => {});

const SECTIONS = [
  {path: 'profile', label: 'Profile', shows: (page: Page) => profileSettings(page).changeName},
  {
    path: 'security',
    label: 'Security',
    shows: (page: Page) => securitySettings(page).changePassword,
  },
  {
    path: 'data',
    label: 'Your data',
    shows: (page: Page) => accountDeletion(page).open,
  },
  {
    path: 'appearance',
    label: 'Appearance',
    shows: (page: Page) => page.getByRole('radio', {name: 'Dark'}),
  },
  {
    path: 'notifications',
    label: 'Notifications',
    shows: (page: Page) => page.getByRole('region', {name: 'Notifications on this device'}),
  },
  {
    path: 'categories',
    label: 'Categories',
    shows: (page: Page) => page.getByRole('region', {name: 'Transactions per category'}),
  },
  {
    path: 'tags',
    label: 'Tags',
    shows: (page: Page) => page.getByRole('region', {name: 'Your tags'}),
  },
  {
    path: 'integrations',
    label: 'Integrations',
    shows: (page: Page) => page.getByRole('heading', {name: 'Access tokens', exact: true}),
  },
] as const;

async function delayRouteCode(page: Page) {
  await slowReplies(page, /\/assets\/.+\.js$/, 750);
}

function currentLabels(nav: Locator) {
  return nav
    .locator('a[aria-current="page"]')
    .evaluateAll((links) => links.map((link) => link.textContent?.trim()));
}

async function expectGroups(nav: Locator) {
  expect(
    await nav.getByRole('list').evaluateAll((lists) => lists.map((list) => list.ariaLabel)),
  ).toEqual(['Account', 'App']);
  for (const label of ['Account', 'App'])
    await expect(nav.getByText(label, {exact: true})).toBeVisible();
  await expect(nav.getByRole('list', {name: 'Account'}).getByRole('listitem')).toHaveText([
    /^Profile/,
    /^Security/,
    /^Your data/,
    /^Billing\s*Coming soon$/,
  ]);
  await expect(nav.getByRole('button').last()).toHaveText('Log out');
  await expect(nav.getByRole('link', {name: /Billing/})).toHaveCount(0);
  await expect(nav.getByText('Coming soon', {exact: true})).toHaveCount(1);
  expect(await effectiveOpacity(nav.getByText('Coming soon', {exact: true}))).toBe(1);
  expect(await effectiveOpacity(nav.getByText('Billing', {exact: true}))).toBeLessThan(1);
}

const firstLineTop = (dialog: Locator) =>
  dialog.locator('header').evaluate((header) => {
    const walker = document.createTreeWalker(header.parentElement!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || header.contains(node)) continue;
      if (node.parentElement!.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.height) return box.top - header.getBoundingClientRect().bottom;
    }
    return Number.NaN;
  });

const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

async function expectClosedOver(page: Page, address: RegExp, underneath: Locator) {
  await expect(settingsDialog(page).root).toBeHidden();
  await expect(page).toHaveURL(address);
  await expect(underneath).toBeVisible();
}

const enterAnimation = (dialog: Locator) =>
  dialog.evaluate((element) => getComputedStyle(element).animationName);

async function openHelpScrolled(page: Page) {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/privacy');
  await page.goto('/help');
  const helpHeading = page.getByRole('heading', {level: 1, name: 'Help'});
  await expect(helpHeading).toBeVisible();
  const scroller = pageScroller(page);
  await scroller.evaluate((element) => (element.scrollTop = 600));
  const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
  return {helpHeading, gear: sidebar(page).settings, scrollTop};
}

test.describe('Settings navigation', () => {
  test('on desktop, Settings opens over the page it is opened from and lists every section in its group, and going back closes it over that page', async ({
    page,
  }) => {
    const {helpHeading, gear, scrollTop} = await openHelpScrolled(page);

    await gear.click();
    const dialog = settingsDialog(page).root;
    expect(await enterAnimation(dialog)).not.toBe('none');
    await animationsSettled(dialog);
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(dialog.getByRole('heading', {level: 1})).toHaveText('Settings');
    await expect(dialog.getByRole('heading', {level: 2, name: 'Profile'})).toBeVisible();
    await expect(
      page
        .getByRole('link', {name: 'Settings', exact: true, includeHidden: true})
        .filter({visible: true}),
    ).toHaveAttribute('aria-current', 'page');
    // Radix: an open dialog hides the page from the accessibility tree.
    await expect(
      page
        .getByRole('navigation', {name: 'Primary', includeHidden: true})
        .locator('[aria-current="page"]'),
    ).toHaveCount(0);
    await expect(page.locator('h1', {hasText: 'Help'})).toBeAttached();
    expect(await scrollTop()).toBe(600);

    const nav = dialog.getByRole('navigation', {name: 'Settings sections'});
    await expect(nav.getByRole('link')).toHaveText(SECTIONS.map((section) => section.label));
    await expectGroups(nav);
    const logOutBox = await boxOf(nav.getByRole('button', {name: 'Log out'}));
    const dialogBox = await boxOf(dialog);
    expect(dialogBox.y + dialogBox.height - (logOutBox.y + logOutBox.height)).toBeLessThan(24);

    await page.goBack();
    await expectClosedOver(page, /\/help$/, helpHeading);
    expect(await scrollTop()).toBe(600);
    await expect(gear).toBeFocused();
  });

  test('on desktop, each Settings section opened over a page shows under its own title, marked in the menu, with its first line at one height', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/help');
    await sidebar(page).settings.click();
    const dialog = settingsDialog(page).root;
    const nav = dialog.getByRole('navigation', {name: 'Settings sections'});
    await expect(profileSettings(page).changeName).toBeVisible();
    const historyLength = () => page.evaluate(() => history.length);
    const entries = await historyLength();

    const firstLines: number[] = [];
    for (const section of [...SECTIONS].reverse()) {
      await nav.getByRole('link', {name: section.label, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      await expect(
        dialog.getByRole('heading', {level: 2, name: section.label, exact: true}),
      ).toBeVisible();
      await expect(section.shows(page)).toBeVisible();
      expect(await currentLabels(nav)).toEqual([section.label]);
      firstLines.push(await firstLineTop(dialog));
    }
    expect(Math.max(...firstLines) - Math.min(...firstLines)).toBeLessThan(1);
    expect(await historyLength()).toBe(entries);
  });

  test('on desktop, a Settings section opens in place of the last, so going back closes Settings', async ({
    page,
  }) => {
    const {helpHeading, gear} = await openHelpScrolled(page);

    await gear.click();
    const dialog = settingsDialog(page).root;
    const nav = dialog.getByRole('navigation', {name: 'Settings sections'});
    for (const section of SECTIONS.filter(
      ({path}) => path === 'integrations' || path === 'security',
    )) {
      await nav.getByRole('link', {name: section.label, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      await expect(section.shows(page)).toBeVisible();
    }

    await page.goBack();
    await expectClosedOver(page, /\/help$/, helpHeading);
  });

  test('on desktop, Settings closes back to the page it is opened from by its close button, Escape or a click outside, and a link on that page opens it at its section', async ({
    page,
  }) => {
    const {helpHeading, gear, scrollTop} = await openHelpScrolled(page);
    const dialog = settingsDialog(page).root;

    await gear.click();
    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expectClosedOver(page, /\/help$/, helpHeading);
    await expect(gear).toBeFocused();

    await gear.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, /\/help$/, helpHeading);

    await gear.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(10, 450);
    await expectClosedOver(page, /\/help$/, helpHeading);
    expect(await scrollTop()).toBe(600);

    await page.getByRole('link', {name: 'Open Security'}).first().click();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expect(dialog.getByRole('heading', {level: 2, name: 'Security'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, /\/help$/, helpHeading);

    await page.goBack();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test('a Settings address opened afresh, or from the privacy notice, opens Settings over Home', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const home = sidebar(page).link('Home');

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(profileSettings(page).changeName).toBeVisible();
    await page.goto('/settings/account');
    await expect(page).toHaveURL(/\/settings\/profile$/);

    await page.goto('/settings/security');
    const dialog = settingsDialog(page).root;
    await expect(dialog.getByRole('heading', {level: 2, name: 'Security'})).toBeVisible();
    expect(await enterAnimation(dialog)).toBe('none');
    await expect(securitySettings(page).changePassword).toBeVisible();
    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expectClosedOver(page, HOME, home);
    await expect(home).toHaveAttribute('aria-current', 'page');

    await page.goto('/privacy');
    await page
      .getByRole('article')
      .getByRole('link', {name: 'Your data', exact: true})
      .first()
      .click();
    await expect(page).toHaveURL(/\/settings\/data$/);
    await expect(accountDeletion(page).open).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, HOME, home);

    await page.goto('/terms');
    await page
      .getByRole('article')
      .getByRole('link', {name: 'Your data', exact: true})
      .first()
      .click();
    await expect(page).toHaveURL(/\/settings\/data$/);
    await expect(settingsDialog(page).root).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, HOME, home);
  });

  test('on a phone, Settings covers the screen over Home, where its button is, and drills into each section', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/');
    await sidebar(page).settings.click();
    await expect(page).toHaveURL(/\/settings$/);
    const dialog = settingsDialog(page).root;
    await animationsSettled(dialog);
    expect(await boxOf(dialog)).toEqual({x: 0, y: 0, width: 390, height: 844});
    const title = dialog.getByRole('heading', {name: 'Settings', level: 1});
    await expect(title).toHaveCSS('font-size', '22px');
    const titleText = title.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().x;
    });
    expect(
      (await boxOf(dialog.getByRole('link', {name: 'Profile'}).locator('svg').first())).x,
    ).toBe(await titleText);
    await expect(dialog.getByRole('heading', {level: 1})).toHaveText('Settings');
    const list = dialog.getByRole('navigation', {name: 'Settings sections'});
    await expect(list.getByRole('link')).toHaveText(SECTIONS.map((section) => section.label));
    await expectGroups(list);
    for (const link of await list.getByRole('link').all())
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const backToList = dialog.getByRole('button', {name: 'Back to Settings'});
    for (const section of SECTIONS) {
      await list.getByRole('link', {name: new RegExp(`^${section.label}`)}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      const heading = dialog.getByRole('heading', {level: 2, name: section.label, exact: true});
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS('font-size', '22px');
      await expect(section.shows(page)).toBeVisible();
      await backToList.click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(list).toBeVisible();
    }

    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(HOME);
    await expect(home(page).title).toBeVisible();
  });

  test('on a phone, a Settings address opened afresh covers the screen and renders Home once Settings closes', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/settings/profile');
    const dialog = settingsDialog(page).root;
    await expect(profileSettings(page).changeName).toBeVisible();
    await animationsSettled(dialog);
    // Radix: Settings hides the page from the accessibility tree.
    await expect(page.locator('main h1')).toHaveCount(0);

    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(HOME);
    await expect(home(page).title).toBeVisible();
  });

  test('moves the dock marker as soon as another page opens', async ({page}) => {
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/upcoming');
    const dock = sidebar(page).navigation;
    await expect.poll(() => currentLabels(dock)).toEqual(['Upcoming']);

    await delayRouteCode(page);
    await dock.getByRole('link', {name: 'Home'}).click();
    await expect(page).toHaveURL(HOME);
    expect(await currentLabels(dock)).toEqual(['Home']);
  });
});
