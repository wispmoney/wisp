import type {Page} from '@playwright/test';

import {HOME_CONNECTION, homeHistory, mockSyntheticHome} from '../../data/home-history.data';
import {demoRecurring, mockRecurringPage} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {mockBankConnections, mockJson} from '../../utils/api-mocks';
import {addDataButton} from '../../utils/bank-picker';
import {boxOf, expectLoaded, layoutShifts, pageScroller} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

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
    expect(connections).toMatchObject({x: home.contentX + 24, y: home.top});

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
    for (const [path, name, ready] of [
      ['/accounts', 'Accounts', page.getByText('Across all accounts', {exact: true})],
      ['/transactions', 'Transactions', page.getByTestId('ledger-day-label').first()],
      ['/insights', 'Insights', page.getByRole('region', {name: 'Cash flow'})],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
      await expect(ready).toBeVisible();
      await expectLoaded(page);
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

const titleAndFirstLine = (page: Page) =>
  page.locator('main h1').evaluate((heading) => {
    const below = heading.parentElement!.getBoundingClientRect().bottom;
    const walker = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const box = node.parentElement!.getBoundingClientRect();
      if (node.textContent!.trim() && box.height > 0 && box.y >= below)
        return {title: heading.getBoundingClientRect().y, firstLine: box.y};
    }
    return null;
  });

test('starts the title and the first line under it at the same heights on Transactions, Recurring, Insights and Accounts', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 800});
  await mockPages(page);
  await page.goto('/transactions');
  await expectLoaded(page);
  const transactions = await titleAndFirstLine(page);
  expect(transactions).not.toBeNull();
  for (const [name, ready] of [
    ['Recurring', page.getByRole('region', {name: /^Left to pay/})],
    ['Insights', page.getByRole('radio', {name: '12 months'})],
    ['Accounts', page.getByTestId(/^account-row-/).first()],
  ] as const) {
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('link', {name}).click();
    await expect(page.getByRole('heading', {name, exact: true, level: 1})).toBeVisible();
    await expect(ready).toBeVisible();
    await expectLoaded(page);
    expect(layoutShifts(transactions, await titleAndFirstLine(page)), name).toEqual([]);
  }
});

test('keeps the title row of Recurring and Accounts at the top while the page scrolls, with a hairline under it, the label of the section under it pinned below it, and on Accounts the total once its figure scrolls under', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await mockPages(page);
  for (const [path, name] of [
    ['/recurring', 'Recurring'],
    ['/accounts', 'Accounts'],
  ] as const) {
    // Each page needs a list longer than the window.
    if (path === '/recurring') await mockRecurringPage(page, demoRecurring());
    else
      await mockBankConnections(
        page,
        [1, 2, 3, 4, 5].map((n) => ({
          ...HOME_CONNECTION,
          id: `00000000-0000-4000-8000-0000000001c${n}`,
          aspspName: `Example Bank ${n}`,
          bankAccounts: HOME_CONNECTION.bankAccounts.map((account) => ({
            ...account,
            id: `00000000-0000-4000-8000-0000000001a${n}`,
          })),
        })),
      );
    await page.goto(path);
    await expectLoaded(page);
    const heading = page.getByRole('heading', {name, exact: true, level: 1});
    const header = page.locator('main header').filter({has: heading});
    await expect(header).not.toHaveAttribute('data-stuck');
    const scroller = pageScroller(page);
    await scroller.evaluate((element) => element.scrollBy(0, 300));
    await expect(header, path).toHaveAttribute('data-stuck', 'true');
    expect(await scroller.evaluate((element) => element.scrollTop), path).toBeGreaterThan(100);
    const [row, shown] = await Promise.all([boxOf(header), boxOf(scroller)]);
    expect(row.y, path).toBeCloseTo(shown.y, 1);
    await expect(header, path).toHaveCSS('border-bottom-color', await themeColour(page, 'border'));

    const pinned = await scroller.evaluate(async (element, under) => {
      const top = () => element.getBoundingClientRect().top;
      const section = element.querySelectorAll('[data-pinned-list] > section')[1];
      element.scrollBy(0, section.getBoundingClientRect().top - top() - under + 8);
      await new Promise(requestAnimationFrame);
      return {
        label: section.firstElementChild!.getBoundingClientRect().top - top(),
        section: section.getBoundingClientRect().top - top(),
      };
    }, row.height);
    expect(pinned.section, path).toBeLessThan(row.height);
    expect(pinned.label, path).toBeCloseTo(row.height, 1);
  }

  // A pinned bank heading is a bar of its own, with the logo in its middle.
  const centres = await page
    .locator('[data-pinned-list] > section')
    .nth(1)
    .evaluate((section) => {
      const heading = section.firstElementChild!;
      const middle = (box: DOMRect) => box.top + box.height / 2;
      return {
        bar:
          middle(heading.getBoundingClientRect()) -
          parseFloat(getComputedStyle(heading).borderBottomWidth) / 2,
        logo: middle(
          heading.querySelector('[data-testid="account-bank-logo"]')!.getBoundingClientRect(),
        ),
      };
    });
  expect(centres.logo).toBeCloseTo(centres.bar, 1);

  // Scrolled under the row, the total shows at its right, in line with each bank's total; back at the top it goes.
  const total = page.getByTestId('accounts-header-total');
  const figure = await page.getByTestId('accounts-total-figure').textContent();
  await expect(total).toHaveCSS('opacity', '1');
  await expect(total).toHaveAttribute('data-total', figure!);
  const bankTotal = page.locator('[data-pinned-list] > section').nth(1).locator('.numeric').first();
  const [totalBox, bankTotalBox] = await Promise.all([boxOf(total), boxOf(bankTotal)]);
  expect(totalBox.x + totalBox.width).toBeCloseTo(bankTotalBox.x + bankTotalBox.width, 1);
  await pageScroller(page).evaluate((element) => element.scrollTo(0, 0));
  await expect(total).toHaveCSS('opacity', '0');
});

test('with twenty years of history, Insights keeps its periods on the title line, scrolling sideways clear of the title', async ({
  page,
}) => {
  await page.setViewportSize({width: 1024, height: 768});
  await mockPages(page);
  await mockSyntheticHome(page, {history: homeHistory({firstMonth: '2005-01'})});
  await page.goto('/insights');
  await expectLoaded(page);
  const periods = page.getByRole('radiogroup', {name: 'Period'});
  await expect(periods.getByRole('radio', {name: '2005'})).toBeAttached();
  await periods.getByRole('radio', {name: 'All'}).click();
  await expect(periods.getByRole('radio', {name: 'All'})).toBeInViewport();
  const layout = await periods.evaluate((group) => {
    const header = group.closest('header')!;
    let strip: Element = group;
    while (strip.parentElement!.parentElement !== header) strip = strip.parentElement!;
    const title = header.querySelector('h1')!.getBoundingClientRect();
    const shown = strip.getBoundingClientRect();
    return {rowHeight: header.getBoundingClientRect().height, gap: shown.left - title.right};
  });
  expect(layout.rowHeight).toBe(48);
  expect(layout.gap).toBeGreaterThanOrEqual(8);
});
