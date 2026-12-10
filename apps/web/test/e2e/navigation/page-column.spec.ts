import type {Page} from '@playwright/test';

import {HOME_CONNECTION, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {mockBankConnections, mockJson} from '../../utils/api-mocks';
import {addDataButton} from '../../utils/bank-picker';
import {boxOf, expectLoaded, pageScroller} from '../../utils/layout';

// Headless Chromium hides scrollbars; desktop Chrome on Linux and Windows takes room for them.
test.use({
  storageState: {cookies: [], origins: []},
  timezoneId: 'Europe/Amsterdam',
  launchOptions: {ignoreDefaultArgs: ['--hide-scrollbars']},
});
test.skip(({browserName}) => browserName !== 'chromium', 'Only Chromium shows the scrollbar');

const scrolls = (page: Page) =>
  pageScroller(page).evaluate((scroller) => scroller.scrollHeight > scroller.clientHeight);

// CSS locators: an open menu or dialog hides the page from the accessibility tree.
const column = async (page: Page) => {
  const sidebar = await page.locator('[data-sidebar="sidebar"]').boundingBox();
  const shellX = sidebar
    ? sidebar.x + sidebar.width
    : (await boxOf(page.locator('header a[href="/"]'))).x;
  // The column holding the page's heading, not the loading bar that lingers beside it after a load.
  const content = await boxOf(page.locator('main > div').filter({has: page.locator('h1, h2')}));
  return {shellX, contentX: content.x, contentWidth: content.width, top: content.y};
};

const title = (page: Page) =>
  page.locator('main h1').evaluate((heading) => ({
    x: heading.getBoundingClientRect().x,
    y: heading.getBoundingClientRect().y,
    // Settings' title shares its block with the tabs, so it has no row of its own.
    contentY: heading.parentElement!.nextElementSibling?.getBoundingClientRect().y ?? null,
  }));

const mockPages = async (page: Page) => {
  await mockSyntheticHome(page);
  // Accounts and Settings ask for more than Home; in CI an unmocked request reaches the API and signs out.
  await mockJson(page, '**/bank-connections/aspsps', []);
  await mockJson(page, '**/notifications', {
    publicKey: null,
    preferences: {bankConnections: true},
  });
};

for (const width of [1440, 1280]) {
  test(`keeps the sidebar and content in place across long and short pages at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    await mockPages(page);

    // Home is longer than the window; Accounts, with one bank, is not.
    await page.goto('/');
    await expect(page.getByTestId('pace-figure')).toBeVisible();
    expect(await scrolls(page)).toBe(true);
    const home = await column(page);

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts'})
      .click();
    // Home's Accounts card has a heading of the same name.
    await expect(
      page.getByRole('heading', {name: 'Accounts', exact: true, level: 1}),
    ).toBeVisible();
    expect(await scrolls(page)).toBe(false);
    expect(await column(page)).toEqual(home);
    const connections = await title(page);
    expect(connections).toMatchObject({x: home.contentX + 16, y: home.top});

    await addDataButton(page).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await column(page)).toEqual(home);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Transactions puts its search beside the title once it lists rows; the title rows compare without one.
    await mockJson(page, '**/bank-transactions?**', {transactions: [], total: 0});
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: /^Transactions/})
      .click();
    await expect(
      page.getByRole('heading', {name: 'Transactions', exact: true, level: 1}),
    ).toBeVisible();
    await expectLoaded(page);
    expect(await column(page)).toEqual(home);
    expect(await title(page)).toEqual(connections);

    await page.goto('/settings/profile');
    await expect(page.getByRole('heading', {name: 'Settings', exact: true})).toBeVisible();
    expect(await column(page)).toEqual(home);
    expect((await title(page)).y).toBe(home.top);
  });
}

for (const width of [320, 390]) {
  test(`starts every page title where Home starts its content on a ${width}px phone`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await mockPages(page);
    await page.goto('/');
    await expect(page.getByTestId('pace-figure')).toBeVisible();
    const home = await column(page);
    for (const [path, name] of [
      ['/accounts', 'Accounts'],
      ['/transactions', 'Transactions'],
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
      expect(await title(page), path).toMatchObject({x: 16, y: home.top});
    }
    // A bank to reconnect puts the count of banks needing attention beside the title.
    await mockBankConnections(page, [
      {...HOME_CONNECTION, status: 'EXPIRED', syncStatus: 'EXPIRED'},
    ]);
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: 'Accounts', exact: true})).toBeVisible();
    const [heading, count] = await Promise.all([
      boxOf(page.getByRole('heading', {name: 'Accounts', exact: true})),
      boxOf(page.getByTestId('accounts-attention-count')),
    ]);
    expect(count.y + count.height / 2).toBe(heading.y + heading.height / 2);
    expect((await title(page)).y).toBe(home.top);
  });
}
