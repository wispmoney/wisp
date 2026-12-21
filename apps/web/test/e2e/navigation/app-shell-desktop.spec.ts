import type {Locator, Page} from '@playwright/test';

import {
  addDataSheet,
  expect,
  settingsDialog,
  sidebar as sidebarParts,
  test,
  transactionList,
} from '../../fixtures';
import {addHistory} from '../../utils/app-shell';
import {
  boxOf,
  contentCard,
  effectiveOpacity,
  expectLoaded,
  layoutShifts,
  pageScroller,
} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam'});

const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;
async function expectHeading(page: Page, name: string) {
  await expect(page.getByRole('heading', {level: 1})).toHaveText(name);
}

async function expectHeadingInset(page: Page, name: string) {
  await expectHeading(page, name);
  const [title, inside] = await Promise.all([
    boxOf(page.getByRole('heading', {level: 1})),
    boxOf(pageScroller(page)),
  ]);
  expect({top: title.y - inside.y, left: title.x - inside.x}, name).toEqual({top: 24, left: 24});
}

const desktopPages = [
  {
    label: 'Transactions',
    url: /\/transactions(?:\?|$)/,
    title: 'Transactions · Wisp',
    expectOpen: (page: Page) => expectHeading(page, 'Transactions'),
  },
  {
    label: 'Insights',
    url: /\/insights(?:\?|$)/,
    title: 'Insights · Wisp',
    expectOpen: (page: Page) => expectHeadingInset(page, 'Insights'),
  },
  {
    label: 'Recurring',
    url: /\/recurring(?:\?|$)/,
    title: 'Recurring · Wisp',
    expectOpen: (page: Page) => expectHeadingInset(page, 'Recurring'),
  },
  {
    label: 'Accounts',
    url: /\/accounts(?:\?|$)/,
    title: 'Accounts · Wisp',
    expectOpen: (page: Page) => expectHeading(page, 'Accounts'),
  },
  {label: 'Home', url: HOME, title: 'Wisp', expectOpen: async () => {}},
];

const cardState = (page: Page) =>
  contentCard(page).evaluate((card) => {
    const {x, y, width, height} = card.getBoundingClientRect();
    const viewport = card.querySelector('[data-page-scroller]')!;
    return {
      box: {x, y, width, height},
      colour: getComputedStyle(card).backgroundColor,
      border: getComputedStyle(card).borderTopWidth,
      scrolls: viewport.scrollHeight > viewport.clientHeight,
      windowScrolls: document.documentElement.scrollHeight > window.innerHeight,
    };
  });

test.describe('the desktop sidebar', () => {
  test.use({viewport: {width: 1440, height: 560}});

  test.beforeEach(async ({page, bankData}) => {
    await addHistory(page, bankData);
  });

  test('shows the logo, Add data, Plan as coming soon and the uncategorized count, with only Settings in its footer', async ({
    page,
  }) => {
    await page.goto('/');
    const sidebar = sidebarParts(page).panel;
    await expect(sidebarParts(page).phoneTabs).toBeHidden();
    const homeLink = sidebar.getByRole('link', {name: 'Wisp home'});
    expect(await boxOf(homeLink.locator('svg').first())).toMatchObject({width: 24, height: 24});
    await expect(homeLink.locator('svg').nth(1)).toBeVisible();
    await expect(sidebar.getByRole('button', {name: 'Add data'})).toBeVisible();
    await expect(sidebar.getByText('Plan')).toBeVisible();
    await expect(sidebar.getByText('Coming soon')).toBeVisible();
    expect(await effectiveOpacity(sidebar.getByText('Coming soon'))).toBe(1);
    expect(await effectiveOpacity(sidebar.getByText('Plan', {exact: true}))).toBeLessThan(1);
    await expect(sidebar.getByRole('link', {name: /Plan/})).toHaveCount(0);
    await expect(sidebar.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    const footer = sidebar.locator('[data-sidebar="footer"]');
    await expect(footer.getByRole('link')).toHaveText(['Settings']);
    await expect(footer.getByRole('button')).toHaveCount(0);
    await expect(sidebar.getByText('owner@example.com')).toHaveCount(0);
  });

  test('sits beside the content card, which scrolls inside under its own bar that widens on hover and while dragged', async ({
    page,
  }) => {
    await page.goto('/');
    const nav = sidebarParts(page).panel.getByRole('navigation', {name: 'Primary'});
    await expect(nav.getByRole('link', {name: 'Home'})).toHaveAttribute('aria-current', 'page');
    await expectLoaded(page);
    const wide = (await boxOf(sidebarParts(page).panel)).width;
    const card = await cardState(page);
    expect(card).toMatchObject({
      box: {x: wide, y: 8, width: 1440 - wide - 8, height: 560 - 16},
      border: '1px',
      scrolls: true,
      windowScrolls: false,
    });
    const viewport = pageScroller(page);
    expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
      'none',
    );
    await expect(cardScrollbar(page)).toBeVisible();
    const bar = cardScrollbar(page);
    const thumb = bar.locator('div');
    const thumbFit = async () => {
      const [strip, box] = await Promise.all([boxOf(bar), boxOf(thumb)]);
      return {
        bar: strip.width,
        thumb: box.width,
        edge: strip.x + strip.width - (box.x + box.width),
      };
    };
    const thumbIs = (colour: string) =>
      thumb.evaluate((element, colour) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = `var(${colour})`;
        element.append(probe);
        const expected = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return getComputedStyle(element).backgroundColor === expected;
      }, colour);
    expect(await thumbIs('--color-scrollbar-thumb')).toBe(true);
    expect(await thumbIs('--color-input')).toBe(false);
    expect(await thumbFit()).toEqual({bar: 10, thumb: 6, edge: 0});
    const [strip, resting] = await Promise.all([boxOf(bar), boxOf(thumb)]);
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height - 20);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
    await expect.poll(() => thumbIs('--color-input')).toBe(true);
    await page.mouse.move(strip.x - 200, strip.y + strip.height / 2);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 6, edge: 0});
    await page.mouse.move(resting.x + 3, resting.y + resting.height / 2);
    await page.mouse.down();
    await page.mouse.move(strip.x - 200, resting.y + resting.height / 2);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
    await page.mouse.up();
    const linkColours = (link: Locator) =>
      link.evaluate((element) => ({
        colour: getComputedStyle(element).backgroundColor,
        border: getComputedStyle(element).borderTopColor,
      }));
    const home = await linkColours(nav.getByRole('link', {name: 'Home'}));
    expect(home.colour).toBe(card.colour);
    expect(home.border).not.toBe(
      (await linkColours(nav.getByRole('link', {name: 'Insights'}))).border,
    );
  });

  test('the mouse wheel scrolls the content card while the window stays at its top', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    const viewport = pageScroller(page);
    await viewport.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  for (const {label, url, title, expectOpen} of desktopPages) {
    const [from, fromLabel] = label === 'Home' ? ['/accounts', 'Accounts'] : ['/', 'Home'];

    test(`opens ${label} under its own tab title and marks it as the current page`, async ({
      page,
    }) => {
      await page.goto(from);
      const nav = sidebarParts(page).panel.getByRole('navigation', {name: 'Primary'});
      await expect(nav.getByRole('link', {name: new RegExp(`^${fromLabel}`)})).toHaveAttribute(
        'aria-current',
        'page',
      );
      const link = nav.getByRole('link', {name: new RegExp(`^${label}`)});
      await link.click();
      await expect(page).toHaveURL(url);
      await expect(page).toHaveTitle(title);
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expectOpen(page);
    });
  }

  test('collapses to its icons beside a wider card, and stays collapsed after a reload and on another page', async ({
    page,
  }) => {
    await page.goto('/');
    const sidebar = sidebarParts(page).panel;
    const nav = sidebar.getByRole('navigation', {name: 'Primary'});
    const homeLink = sidebar.getByRole('link', {name: 'Wisp home'});
    const footer = sidebar.locator('[data-sidebar="footer"]');
    await expect(sidebar.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expectLoaded(page);
    const [symbolOpen, controlsOpen, {width: wide}] = await Promise.all([
      boxOf(homeLink.locator('svg').first()),
      sidebarControls(sidebar),
      boxOf(sidebar),
    ]);

    await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
    const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
    await expect(expand).toBeVisible();
    await expect(homeLink).toHaveCount(0);
    await expect(sidebar.locator('[data-sidebar="trigger"]')).toHaveCount(0);
    await expect
      .poll(async () => {
        const box = await boxOf(expand.locator('svg').first());
        return [box.x - symbolOpen.x, box.y - symbolOpen.y, box.width - symbolOpen.width].every(
          (change) => Math.abs(change) <= 0.5,
        );
      })
      .toBe(true);
    await expect
      .poll(async () => layoutShifts(controlsOpen, await sidebarControls(sidebar)))
      .toEqual([]);
    await expect
      .poll(async () => (await boxOf(footer.getByRole('link', {name: 'Settings'}))).width)
      .toBe(36);
    await expect.poll(async () => (await boxOf(sidebar)).width).toBeLessThan(wide / 3);
    await expect
      .poll(async () => {
        const [narrow, {box}] = await Promise.all([boxOf(sidebar), cardState(page)]);
        return layoutShifts(
          {x: narrow.width, y: 8, width: 1440 - 8 - narrow.width, height: 560 - 16},
          box,
        );
      })
      .toEqual([]);
    await page.reload();
    await expect(expand).toBeVisible();
    await nav.getByRole('link', {name: 'Insights'}).click();
    await expect(page).toHaveURL(/\/insights(?:\?|$)/);
    await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
    await expect(expand).toBeVisible();
  });

  test('collapsed, its logo turns into the expand icon on hover, expands it, and it stays open after a reload', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('collapsed-once')) return;
      sessionStorage.setItem('collapsed-once', 'true');
      localStorage.setItem('wisp-sidebar-collapsed', 'true');
    });
    await page.goto('/insights');
    const sidebar = sidebarParts(page).panel;
    const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
    const [logo, expandIcon] = [expand.locator('svg').first(), expand.locator('svg').nth(1)];
    await expect(logo).toBeVisible();
    await expect(expandIcon).toBeHidden();
    await expand.hover();
    await expect(logo).toBeHidden();
    await expect(expandIcon).toBeVisible();
    await expect(expand).toHaveAccessibleName('Expand sidebar');
    await expand.click();
    await expect(sidebar.getByRole('link', {name: 'Wisp home'})).toBeVisible();
    await page.reload();
    await expect(sidebar.getByRole('button', {name: 'Collapse sidebar'})).toBeVisible();
  });
});

test('the collapsed sidebar opens Settings over the page, and closing Settings returns to that page', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1440, height: 560});
  await page.addInitScript(() => localStorage.setItem('wisp-sidebar-collapsed', 'true'));
  await page.goto('/insights');
  const sidebar = sidebarParts(page).panel;
  const nav = sidebar.getByRole('navigation', {name: 'Primary'});
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveAccessibleName(/^Insights/);

  await sidebar.getByRole('link', {name: 'Settings'}).click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page).toHaveTitle('Settings · Wisp');
  await expect(settingsDialog(page).root).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
  await settingsDialog(page).root.getByRole('button', {name: 'Close Settings'}).click();
  await expect(page).toHaveURL(/\/insights(?:\?|$)/);
  await expect(settingsDialog(page).root).toHaveCount(0);
});

test('collapsed, the sidebar names its items beside them, over everything in the card, the Transactions totals included', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.addInitScript(() => localStorage.setItem('wisp-sidebar-collapsed', 'true'));
  await addHistory(page, bankData);
  await page.goto('/transactions');
  const sidebar = sidebarParts(page).panel;
  const footer = sidebar.locator('[data-sidebar="footer"]');
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  const totals = transactionList(page).totals;
  await expect(totals).toBeVisible();
  for (const [control, name] of [
    [footer.getByRole('link', {name: 'Settings'}), 'Settings'],
    [sidebar.getByRole('button', {name: 'Add data'}), 'Add data'],
  ] as const) {
    await control.hover();
    const tip = page.locator('[data-radix-popper-content-wrapper]').filter({hasText: name});
    await expect(tip).toBeVisible();
    expect(await topmost(tip), name).toBe(true);
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await page.mouse.move(700, 400);
  }
});

test("with a mouse, another page opens at its top and Back returns the content card to a scrolled list's place", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await addHistory(page, bankData);
  await page.goto('/transactions');
  const viewport = page.locator('[data-page-scroller]');
  const totals = transactionList(page).totals;
  await expect(totals).toBeVisible();
  await viewport.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
  await sidebarParts(page).panel.getByRole('link', {name: 'Accounts'}).click();
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
  expect(await viewport.evaluate((element) => element.scrollTop)).toBe(0);
  await page.goBack();
  await expect(totals).toBeVisible();
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
});

test("with a mouse, the content card's bar stays clear of the Transactions bars pinned over it", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await addHistory(page, bankData);
  await page.goto('/transactions');
  const viewport = page.locator('[data-page-scroller]');
  const totals = transactionList(page).totals;
  await expect(totals).toBeVisible();
  await expect
    .poll(async () => {
      const [track, bar] = await Promise.all([boxOf(cardScrollbar(page)), boxOf(totals)]);
      return Math.abs(track.y + track.height - bar.y) <= 0.5;
    })
    .toBe(true);
  const trackEnd = async () => {
    const [track, shown] = await Promise.all([boxOf(cardScrollbar(page)), boxOf(viewport)]);
    return Math.round(shown.y + shown.height - (track.y + track.height));
  };
  await page.setViewportSize({width: 1440, height: 440});
  await expect.poll(trackEnd).toBe(0);
  await viewport.evaluate((element) => element.scrollTo({top: element.scrollHeight}));
  await expect
    .poll(async () => {
      const [bar, shown] = await Promise.all([boxOf(totals), boxOf(viewport)]);
      return Math.round(shown.y + shown.height - (bar.y + bar.height));
    })
    .toBe(24);
  await page.setViewportSize({width: 1024, height: 600});
  await viewport.hover();
  await page.mouse.wheel(0, 120);
  const toolbar = transactionList(page).header;
  await expect(toolbar).toHaveAttribute('data-stuck', 'true');
  const pinned = await boxOf(toolbar);
  expect(
    await cardScrollbar(page).evaluate(
      (bar, y) => {
        const thumb = bar.firstElementChild!.getBoundingClientRect();
        const x = thumb.x + thumb.width / 2;
        const at = (top: number, within: Element) => {
          const hit = document.elementFromPoint(x, top);
          return !!hit && within.contains(hit);
        };
        return {
          alongToolbar: at(y, bar),
          thumb: at(thumb.y + thumb.height / 2, bar.firstElementChild!),
        };
      },
      pinned.y + pinned.height / 2,
    ),
  ).toEqual({alongToolbar: true, thumb: true});
});

const sidebarControls = (sidebar: Locator) =>
  sidebar.locator('[data-sidebar="action"], [data-sidebar="menu-button"]').evaluateAll((controls) =>
    controls.map((control) => {
      const icon = control.querySelector('svg')?.getBoundingClientRect();
      const box = control.getBoundingClientRect();
      return {iconX: icon?.x, iconY: icon?.y, y: box.y, height: box.height};
    }),
  );

const cardScrollbar = (page: Page) =>
  page.locator('[data-sidebar="inset"] > div > [data-orientation="vertical"]');

const topmost = (locator: Locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const y = box.y + box.height / 2;
    return [box.x + box.width / 2, box.right - 4].every((x) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && element.contains(hit);
    });
  });

test.describe('on a tablet', () => {
  test.use({viewport: {width: 1024, height: 560}, hasTouch: true, isMobile: true});

  test("the content card scrolls natively, with the touch screen's own bar", async ({
    page,
    bankData,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(sidebarParts(page).panel).toBeVisible();
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const viewport = page.locator('[data-page-scroller]');
    expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
      'auto',
    );
    await expect(page.locator('[data-orientation="vertical"][style*="--radix"]')).toHaveCount(0);
    await viewport.evaluate((element) => element.scrollBy(0, 300));
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    const sidebar = sidebarParts(page).panel;
    const symbol = sidebar.getByRole('link', {name: 'Wisp home'}).locator('svg').first();
    const [symbolOpen, controlsOpen] = await Promise.all([boxOf(symbol), sidebarControls(sidebar)]);
    await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
    const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
    await expect(expand).toBeVisible();
    const targets = [
      expand,
      sidebar.getByRole('button', {name: 'Add data'}),
      ...(await sidebar.locator('[data-sidebar="menu-button"][href]').all()),
    ];
    await expect
      .poll(async () => {
        const boxes = await Promise.all(targets.map(boxOf));
        return boxes.filter((box) => box.width < 44 || box.height < 44).length;
      })
      .toBe(0);
    await expect
      .poll(async () => {
        const box = await boxOf(expand.locator('svg').first());
        return [box.x - symbolOpen.x, box.y - symbolOpen.y].every(
          (change) => Math.abs(change) <= 0.5,
        );
      })
      .toBe(true);
    await expect
      .poll(async () => layoutShifts(controlsOpen, await sidebarControls(sidebar)))
      .toEqual([]);
  });
});

test('old Connections, Transactions, merchants and recurring links open the pages that hold them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await addHistory(page, bankData);

  await page.goto('/bank-connections?result=cancelled');
  await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
  await expect(
    addDataSheet(page).root.getByRole('heading', {name: "You didn't finish at your bank"}),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/bank-transactions?search=Example%20Market');
  await expect(page).toHaveURL(/\/transactions\?search=Example(?:\+|%20)Market$/);
  await expect(transactionList(page).search).toHaveValue('Example Market');

  await page.goto('/transactions?merchants=open');
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
  const series = 'a'.repeat(32);
  await page.goto(`/?recurring=open&series=${series}`);
  await expect(page).toHaveURL(`/recurring?series=${series}`);
});
