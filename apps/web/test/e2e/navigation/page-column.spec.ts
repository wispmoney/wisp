import type {Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {accountsPage, addDataPage, expect, home as homeParts, sidebar, test} from '../../fixtures';
import {
  UNDER_THE_LID,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  pageColumn,
  pageScroller,
  pastTheCover,
  wheelPage,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

// Chromium: hides scrollbars when headless; desktop Chrome on Linux and Windows takes room for them.
test.use({
  timezoneId: 'Europe/Amsterdam',
  launchOptions: {ignoreDefaultArgs: ['--hide-scrollbars']},
});
test.skip(({browserName}) => browserName !== 'chromium', 'Only Chromium shows the scrollbar');

const scrolls = (page: Page) =>
  pageScroller(page).evaluate((scroller) => scroller.scrollHeight > scroller.clientHeight);

// Base UI: an open menu or dialog hides the page from the accessibility tree.
const column = async (page: Page) => {
  const shellX = (await boxOf(pageColumn(page))).x;
  const content = await boxOf(
    page
      .getByTestId('page-content')
      .locator('> div')
      .filter({has: page.locator('h1, h2')}),
  );
  return {shellX, contentX: content.x, contentWidth: content.width, top: content.y};
};

const SCROLLBAR = 15;

const title = (page: Page) =>
  page.locator('main h1').evaluate((heading) => ({
    x: heading.getBoundingClientRect().x,
    y: heading.getBoundingClientRect().y,
    contentY: heading.parentElement!.nextElementSibling?.getBoundingClientRect().y ?? null,
  }));

const BILL_DAYS = [2, 3, 4, 8, 12, 15, 18, 21, 24, 27];
const BILL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

const billsBankData = () =>
  fetchedThrough(
    '2026-11-05',
    BILL_DAYS.flatMap((day, index) =>
      payments(
        `Example Bill ${index + 1}`,
        'HOUSING_AND_UTILITIES',
        onDay(day < 5 ? [...BILL_MONTHS, '2026-11'] : BILL_MONTHS, day).map(
          (date) => [date, `-${20 + index}.00`] as [string, string],
        ),
      ),
    ),
  );

const addHistory = async (page: Page, bankData: BankData) => {
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(cashFlowBankData());
};

for (const width of [1440, 1280]) {
  test(`keeps the top bar and content in place across long and short pages at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    await addHistory(page, bankData);

    await page.goto('/transactions');
    await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible();
    await expectLoaded(page);
    expect(await scrolls(page)).toBe(true);
    const {shellX} = await column(page);
    const {x, y} = await title(page);

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts'})
      .click();
    await expect(
      page.getByRole('heading', {name: 'Accounts', exact: true, level: 1}),
    ).toBeVisible();
    expect(await scrolls(page)).toBe(false);
    const accounts = await column(page);
    expect(accounts).toMatchObject({shellX});
    expect(await title(page)).toMatchObject({x, y});

    await sidebar(page).addData.click();
    await expect(addDataPage(page).start).toBeFocused();
    await addDataPage(page).leave();
    await expectLoaded(page);
    expect(await column(page)).toEqual(accounts);
  });
}

const titleMiddle = async (page: Page) => {
  const {y, height} = await boxOf(page.locator('main h1'));
  return y + height / 2;
};

for (const width of [320, 390]) {
  test(`draws the titles of Transactions and Trends at one height on a ${width}px phone, with short and long dates`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await addHistory(page, bankData);
    const places: number[] = [];
    for (const [path, name, ready] of [
      ['/transactions', 'Transactions', page.getByRole('main').getByRole('listitem').first()],
      ['/trends', 'Trends', page.getByRole('region', {name: 'By category'})],
      [
        '/trends?interval=custom&period=2025-09-28&to=2026-09-28',
        'Trends',
        page.getByRole('region', {name: 'By category'}),
      ],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
      await expect(ready).toBeVisible();
      await expectLoaded(page);
      places.push(await titleMiddle(page));
    }
    for (const place of places) expect(place).toBeCloseTo(places[0], 1);
  });

  test(`the title of Accounts keeps its height beside the banks that need attention on a ${width}px phone`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await addHistory(page, bankData);
    await page.goto('/accounts');
    const title = page.getByRole('heading', {name: 'Accounts', exact: true});
    await expect(accountsPage(page).totalFigure).toBeVisible();
    await expectLoaded(page);
    const alone = await titleMiddle(page);
    await bankData({bankName: 'Example Expired Bank', status: 'EXPIRED', accounts: [{}]});
    await page.goto('/accounts');
    const [heading, count] = await Promise.all([
      boxOf(title),
      boxOf(page.getByRole('button', {name: '1 bank needs attention'})),
    ]);
    expect(count.y + count.height / 2).toBe(heading.y + heading.height / 2);
    expect(await titleMiddle(page)).toBeCloseTo(alone, 1);
  });
}

for (const {width, left, column, firstOnHome, sides} of [
  {width: 320, left: 16.4, column: 287.2, firstOnHome: 'balance', sides: 0},
  {width: 390, left: 20, column: 350, firstOnHome: 'balance', sides: 0},
  {width: 768, left: 70, column: 628, firstOnHome: 'balance', sides: 0},
  {width: 834, left: 103, column: 628, firstOnHome: 'balance', sides: 0},
  {width: 999, left: 185.5, column: 628, firstOnHome: 'balance', sides: 0},
  {width: 1000, left: 27, column: 570, firstOnHome: 'spending', sides: 1},
  {width: 1440, left: 72, column: 787.7, firstOnHome: 'spending', sides: 1},
] as const)
  test(`at ${width}px, Home and Transactions start at the same height and left edge and share one column`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(homeParts(page).figure).toBeVisible();
    const spending = await boxOf(homeParts(page).spending);
    const firstRow = await boxOf(homeParts(page)[firstOnHome]);
    const sideTops = () =>
      page
        .getByRole('complementary')
        .filter({visible: true})
        .evaluateAll((all) => all.map((side) => side.getBoundingClientRect().y));
    const homeSides = await sideTops();
    expect(homeSides).toHaveLength(sides);
    await page.goto('/transactions');
    const heading = page.getByRole('heading', {name: 'Transactions', level: 1});
    await expect(heading).toBeVisible();
    const line = await boxOf(heading.locator('xpath=ancestor::header'));
    expect(line.y).toBe(firstRow.y);
    expect(await sideTops()).toEqual(homeSides);
    for (const box of [spending, line]) {
      expect(box.x).toBeCloseTo(left, 0);
      expect(Math.abs(box.width - column)).toBeLessThanOrEqual(SCROLLBAR);
    }
    expect(spending.x).toBeCloseTo(line.x, 1);
    expect(spending.width).toBeCloseTo(line.width, 1);
  });

test('going offline on a 320px phone keeps the height of the bar over a category', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 844});
  await addHistory(page, bankData);
  await page.goto('/trends/categories/GROCERIES');
  const header = page.getByTestId('app-phone-header');
  await expect(header.getByRole('heading', {level: 1})).toBeVisible();
  await expectLoaded(page);
  const before = await boxOf(header);
  await page.context().setOffline(true);
  await expect(page.getByRole('status').filter({hasText: /^Offline/, visible: true})).toBeVisible();
  expect(layoutShifts(before, await boxOf(header))).toEqual([]);
});

for (const width of [390, 720, 999])
  test(`at ${width}px, the offline line starts where the page's title row starts`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 844});
    await addHistory(page, bankData);
    const starts: Record<string, number> = {};
    const title = page.getByRole('heading', {level: 1}).filter({visible: true});
    const back = page.getByRole('link', {name: 'Back to Home'});
    for (const [path, first] of [
      ['/transactions', title],
      ['/trends', title],
      ['/upcoming', title],
      ['/accounts', back],
      ['/help', title],
    ] as const) {
      await page.goto(path);
      await expect(title).toBeVisible();
      await expectLoaded(page);
      await page.context().setOffline(true);
      const icon = page.locator('main [data-state-line] svg').filter({visible: true});
      await expect(icon).toBeVisible();
      starts[path] = Math.round((await boxOf(icon)).x - (await boxOf(first)).x);
      await page.context().setOffline(false);
    }
    expect(
      Object.values(starts).filter((start) => Math.abs(start) > 1),
      JSON.stringify(starts),
    ).toEqual([]);
  });

const switchPlace = async (
  page: Page,
  [path, tabs]: readonly [path: string, tabs: string],
  atSize: typeof atUsualText,
) => {
  await page.goto(path);
  const list = page.getByRole('tablist', {name: tabs, exact: true});
  await expect(list).toBeVisible();
  await expectLoaded(page);
  const place = {top: 0, underTitleRow: 0};
  await atSize(page, async () => {
    const {y, height} = await boxOf(page.locator('[data-title-line]').filter({visible: true}));
    place.top = (await boxOf(list)).y;
    place.underTitleRow = place.top - y - height;
  });
  return place;
};

for (const [width, text, atSize, held] of [
  [320, 'usual', atUsualText, 'underTitleRow'],
  [390, 'usual', atUsualText, 'top'],
  [768, 'usual', atUsualText, 'top'],
  [390, 'large', atLargeText, 'underTitleRow'],
] as const)
  test(`at ${width}px with ${text} text, the switch has one place under the title on Trends and on Upcoming`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(billsBankData());
    const trends = await switchPlace(page, ['/trends', 'Show'], atSize);
    const upcoming = await switchPlace(page, ['/upcoming', 'Kind'], atSize);
    expect(layoutShifts(trends[held], upcoming[held])).toEqual([]);
  });

test('starts the title at the same place on Transactions, Upcoming and Trends, level with the column beside it, which stays there as the page scrolls', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 800});
  await addHistory(page, bankData);
  const titleAt = async (path: string) => {
    await page.goto(path);
    await expectLoaded(page);
    const {x, y, height} = await boxOf(page.getByRole('heading', {level: 1}));
    return {x, y, height};
  };
  const transactions = await titleAt('/transactions');
  for (const path of ['/upcoming', '/trends'])
    expect(layoutShifts(transactions, await titleAt(path)), path).toEqual([]);

  await page.goto('/transactions');
  await expectLoaded(page);
  const side = page.getByRole('complementary').filter({visible: true});
  for (const atSize of [atUsualText, atLargeText])
    await atSize(page, async () => {
      const title = await boxOf(page.getByRole('heading', {level: 1}));
      const beside = await boxOf(side);
      expect(beside.y).toBe(title.y);
      await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 200));
      expect(layoutShifts(beside, await boxOf(side))).toEqual([]);
      await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    });
});

test('on a phone, the title and the switch of Trends cover the top edge of a scrolled page', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 500});
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(billsBankData());
  await page.goto('/trends');
  await expectLoaded(page);
  await wheelPage(page.getByRole('main'), 300);
  const header = await boxOf(page.locator('[data-opener-part=header]'));
  expect(header.y).toBeCloseTo((await boxOf(pageScroller(page))).y - UNDER_THE_LID, 1);
});

test('keeps the title row of Accounts at the top while the page scrolls, with a hairline under it, the label of the section under it pinned below it, and the total once its figure scrolls under', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 500});
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(billsBankData());
  for (const n of [2, 3, 4, 5])
    await bankData({
      bankName: `Example Bank ${n}`,
      accounts: [{balance: `${n}00.00`}, {alias: 'Savings', balance: `${n}000.00`}],
    });
  const [path, name, sections, which] = [
    '/accounts',
    'Accounts',
    'section:has(> [data-group-heading])',
    1,
  ] as const;
  await page.goto(path);
  const heading = page.getByRole('heading', {name, exact: true, level: 1});
  const header = page.getByTestId('page-title-row').filter({has: heading});
  await expect(header).not.toHaveAttribute('data-stuck');
  const scroller = pageScroller(page);
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollHeight - element.clientHeight), {
      message: `${path} renders all its rows`,
    })
    .toBeGreaterThan(300);
  await expectLoaded(page);
  await scroller.evaluate((element) => element.scrollBy(0, 300));
  await expect(header, path).toHaveAttribute('data-stuck', 'true');
  expect(await scroller.evaluate((element) => element.scrollTop), path).toBeGreaterThan(100);
  const [row, shown] = await Promise.all([boxOf(header), boxOf(scroller)]);
  expect(row.y, path).toBeCloseTo(shown.y - UNDER_THE_LID, 1);
  const covered = row.height - UNDER_THE_LID;
  await expect(header, path).toHaveCSS('border-bottom-color', await themeColour(page, 'rule'));

  const pinned = await scroller.evaluate(
    async (element, {under, sections, which}) => {
      const top = () => element.getBoundingClientRect().top;
      const section = element.querySelectorAll(sections)[which];
      element.scrollBy(0, section.getBoundingClientRect().top - top() - under + 8);
      await new Promise(requestAnimationFrame);
      return {
        label: section.firstElementChild!.getBoundingClientRect().top - top(),
        section: section.getBoundingClientRect().top - top(),
      };
    },
    {under: covered, sections, which},
  );
  expect(pinned.section, path).toBeLessThan(covered);
  expect(pinned.label, path).toBeCloseTo(covered, 0);
  const section = page.locator(`main ${sections}`).nth(which);
  expect(
    await pastTheCover(section.locator('> :first-child'), section.locator('li, li button')),
    path,
  ).toEqual([]);

  const bankSection = page.locator('section:has(> [data-group-heading])').nth(1);
  const bar = await bankSection.evaluate((section) => {
    const heading = section.firstElementChild!;
    const box = heading.getBoundingClientRect();
    return box.top + box.height / 2 + parseFloat(getComputedStyle(heading).borderTopWidth) / 2;
  });
  const logo = await boxOf(bankSection.getByTestId('account-bank-logo').first());
  expect(logo.y + logo.height / 2).toBeCloseTo(bar, 1);

  const total = page.getByTestId('accounts-header-total');
  const figure = await accountsPage(page)
    .total.getByText(/^€[\d,.]+$/)
    .first()
    .textContent();
  await expect(total).toHaveCSS('opacity', '1');
  await expect(total).toHaveAttribute('data-total', figure!);
  const [totalBox, addBox] = await Promise.all([
    boxOf(total),
    boxOf(header.getByRole('button', {name: 'Add data'})),
  ]);
  expect(totalBox.x + totalBox.width).toBeLessThan(addBox.x);
  await pageScroller(page).evaluate((element) => element.scrollTo(0, 0));
  await expect(total).toHaveCSS('opacity', '0');
});
