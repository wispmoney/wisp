import type {Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {
  accountsPage,
  expect,
  home as homeParts,
  sidebar,
  test,
  transactionList,
} from '../../fixtures';
import {boxOf, expectLoaded, layoutShifts, pageScroller} from '../../utils/layout';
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

// Radix: an open menu or dialog hides the page from the accessibility tree.
const column = async (page: Page) => {
  const panel = await sidebar(page).panel.boundingBox();
  const shellX = panel ? panel.x + panel.width : 0;
  const content = await boxOf(
    page
      .getByTestId('page-content')
      .locator('> div')
      .filter({has: page.locator('h1, h2')}),
  );
  return {shellX, contentX: content.x, contentWidth: content.width, top: content.y};
};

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
  test(`keeps the sidebar and content in place across long and short pages at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 640});
    await addHistory(page, bankData);

    await page.goto('/');
    await expect(homeParts(page).pace).toBeVisible();
    expect(await scrolls(page)).toBe(true);
    const home = await column(page);

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts'})
      .click();
    await expect(
      page.getByRole('heading', {name: 'Accounts', exact: true, level: 1}),
    ).toBeVisible();
    expect(await scrolls(page)).toBe(false);
    expect(await column(page)).toEqual(home);
    const connections = await title(page);
    expect(connections).toMatchObject({x: home.contentX + 24, y: home.top});

    await sidebar(page).addData.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await column(page)).toEqual(home);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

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
  });
}

for (const width of [320, 390]) {
  test(`starts every page title where Home's starts on a ${width}px phone`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(homeParts(page).pace).toBeVisible();
    const place = async () => {
      const {x, y} = await title(page);
      return {x, y};
    };
    const home = await place();
    expect(home.x).toBe(16);
    for (const [path, name, ready] of [
      ['/accounts', 'Accounts', page.getByText('Across all accounts', {exact: true})],
      [
        '/transactions',
        'Transactions',
        page.getByRole('main').getByRole('heading', {level: 2}).first(),
      ],
      ['/insights', 'Insights', page.getByRole('region', {name: 'By category'})],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
      await expect(ready).toBeVisible();
      await expectLoaded(page);
      expect(layoutShifts(home, await place()), path).toEqual([]);
    }
    await bankData({bankName: 'Example Expired Bank', status: 'EXPIRED', accounts: [{}]});
    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: 'Accounts', exact: true})).toBeVisible();
    const [heading, count] = await Promise.all([
      boxOf(page.getByRole('heading', {name: 'Accounts', exact: true})),
      boxOf(page.getByRole('button', {name: '1 bank needs attention'})),
    ]);
    expect(count.y + count.height / 2).toBe(heading.y + heading.height / 2);
    expect(layoutShifts(home, await place())).toEqual([]);
  });
}

for (const [name, path] of [
  ['Insights', '/insights'],
  ['a category', '/insights/categories/GROCERIES'],
] as const)
  test(`going offline on a 320px phone keeps the height of the bar over ${name}`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 844});
    await addHistory(page, bankData);
    await page.goto(path);
    const header = page.getByTestId('app-phone-header');
    await expect(header.getByRole('heading', {level: 1})).toBeVisible();
    await expectLoaded(page);
    const before = await boxOf(header);
    await page.context().setOffline(true);
    await expect(header.getByRole('status')).toBeVisible();
    expect(layoutShifts(before, await boxOf(header))).toEqual([]);
  });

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
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 800});
  await addHistory(page, bankData);
  await page.goto('/transactions');
  await expect(transactionList(page).dayHeadings.first()).toBeVisible();
  await expectLoaded(page);
  const transactions = await titleAndFirstLine(page);
  expect(transactions).not.toBeNull();
  for (const [name, ready] of [
    ['Recurring', page.getByRole('region', {name: /^Left to pay/})],
    ['Accounts', accountsPage(page).accounts.first()],
    ['Insights', page.getByRole('region', {name: 'By category'})],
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
  for (const [path, name] of [
    ['/recurring', 'Recurring'],
    ['/accounts', 'Accounts'],
  ] as const) {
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

  const bankSection = page.locator('[data-pinned-list] > section').nth(1);
  const bar = await bankSection.evaluate((section) => {
    const heading = section.firstElementChild!;
    const box = heading.getBoundingClientRect();
    return box.top + box.height / 2 - parseFloat(getComputedStyle(heading).borderBottomWidth) / 2;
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
  const bankTotal = page.locator('[data-pinned-list] > section').nth(1).getByText(/^€/).first();
  const [totalBox, bankTotalBox] = await Promise.all([boxOf(total), boxOf(bankTotal)]);
  expect(totalBox.x + totalBox.width).toBeCloseTo(bankTotalBox.x + bankTotalBox.width, 1);
  await pageScroller(page).evaluate((element) => element.scrollTo(0, 0));
  await expect(total).toHaveCSS('opacity', '0');
});
