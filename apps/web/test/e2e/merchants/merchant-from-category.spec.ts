import type {Locator, Page} from '@playwright/test';

import {
  BURGER,
  BURGER_ONLINE,
  MERCHANTS_NOW,
  burgerPayment,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {expect, merchantPanel, test, transactionDetails} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {mostLayersDuring} from '../../utils/layer-frames';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  layoutShifts,
  swipeDrawerDown,
} from '../../utils/layout';
import {merchantIdOf} from '../../utils/trends';
import {wheelTo} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const CATEGORY = '/trends/categories/EATING_OUT?span=all';

const shops = ['Example Bakery', 'Example Diner', 'Example Grill', 'Example Noodles'];

test.beforeEach(async ({page, bankData}) => {
  await page.clock.setFixedTime(MERCHANTS_NOW);
  await bankData(
    fetchedToday([
      ...Array.from({length: 25}, (_, index) =>
        burgerPayment(`2026-09-${String(25 - index).padStart(2, '0')}`, '-8.00'),
      ),
      ...shops.map((name) =>
        burgerPayment('2026-08-12', '-90.00', name, {merchant: {brand: name}}),
      ),
    ]),
  );
});

const merchantRow = (page: Page) =>
  page
    .getByRole('region', {name: 'Top merchants'})
    .getByRole('link', {name: new RegExp(`^${BURGER}`)});

const wordsOutsideCells = (table: Locator) =>
  table.evaluate((root) => {
    const room = root.getBoundingClientRect();
    const words = [...root.querySelectorAll('th, td')].map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return {row: cell.parentElement, text: cell.textContent, box: range.getBoundingClientRect()};
    });
    // Safari: rounds a font's height up, so the boxes of two lines one below the other share a pixel.
    const isOnLineOf = (a: DOMRect, b: DOMRect) => {
      const middle = (a.top + a.bottom) / 2;
      return middle > b.top && middle < b.bottom;
    };
    const isOver = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 && b.left < a.right - 0.5 && (isOnLineOf(a, b) || isOnLineOf(b, a));
    return words
      .filter(
        ({row, box}, index) =>
          box.left < room.left - 0.5 ||
          box.right > room.right + 0.5 ||
          words.some((other, at) => at > index && other.row === row && isOver(box, other.box)),
      )
      .map(({text}) => text);
  });

async function openRow(page: Page) {
  await page.goto(CATEGORY);
  const row = merchantRow(page);
  await wheelTo(page.getByRole('main'), row);
  const place = await boxOf(row);
  await row.click();
  const details = merchantPanel(page);
  await expect(details.name(BURGER)).toBeVisible();
  await animationsSettled(details.root);
  return {row, place, details};
}

async function openByLink(page: Page) {
  await page.goto(`${CATEGORY}&merchant=${await merchantIdOf(page, BURGER)}`);
  const details = merchantPanel(page);
  await expect(details.name(BURGER)).toBeVisible();
  return details;
}

async function openAndGoBack(page: Page, opened: Locator) {
  const leftPage = page.getByRole('region', {name: 'Top merchants', includeHidden: true});
  await expect(leftPage).toHaveCount(1);
  await opened.click();
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await expect(leftPage).toHaveCount(0);
  await expect(transactionDetails(page).root).toBeVisible();
  await page.goBack();
  await expect(opened).toBeFocused();
}

for (const width of [390, 999, 1280]) {
  test(`at ${width}px a merchant opens from its row, and Close, Escape and Back return to the row in the same place`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 700});
    const {row, place, details} = await openRow(page);
    await expect(page).toHaveURL(/[?&]merchant=/);
    await expect(details.kind).toBeFocused();
    for (const leave of [
      () => details.close.click(),
      () => page.keyboard.press('Escape'),
      () => page.goBack(),
    ]) {
      await leave();
      await expect(details.root).toHaveCount(0);
      await expect(page).not.toHaveURL(/[?&]merchant=/);
      await expect(row).toBeFocused();
      expect(layoutShifts(place, await boxOf(row))).toEqual([]);
      await row.press('Enter');
      await expect(details.name(BURGER)).toBeVisible();
      await animationsSettled(details.root);
    }
  });

  test(`at ${width}px a transaction opened from the merchant takes its place, and Back returns to it in the same place`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 700});
    const {details} = await openRow(page);
    await details.interval('Year').click();
    const opened = details.rows.nth(8);
    await wheelTo(details.root, opened);
    await animationsSettled(details.root);
    const place = await boxOf(opened);
    expect(await mostLayersDuring(page, () => openAndGoBack(page, opened))).toBe(1);
    await animationsSettled(details.root);
    expect(layoutShifts(place, await boxOf(opened))).toEqual([]);
    await expect(details.interval('Year')).toHaveAttribute('aria-selected', 'true');
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(CATEGORY);
  });
}

for (const width of [390, 1280]) {
  test(`at ${width}px Back puts a transaction of a grown list where it was pressed, with the statement names folded again`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      fetchedToday(
        ['One', 'Two', 'Three'].map((branch) =>
          burgerPayment('2026-07-10', '-8.00', `${BURGER_ONLINE} ${branch}`, {
            merchant: {brand: BURGER},
          }),
        ),
      ),
    );
    await page.setViewportSize({width, height: 700});
    const details = await openByLink(page);
    await details.foldNames.click();
    await expect(details.names).toHaveCount(4);
    const opened = details.rows.nth(17);
    await wheelTo(details.root, details.rows.nth(19));
    await animationsSettled(details.root);
    const place = await boxOf(opened);
    await openAndGoBack(page, opened);
    await animationsSettled(details.root);
    await expect(details.names).toHaveCount(0);
    expect((await boxOf(opened)).y).toBeCloseTo(place.y, 0);
  });
}

test('Back to a list that starts over after a reload keeps the place, with the focus on a transaction in sight', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  const details = await openByLink(page);
  await wheelTo(details.root, details.rows.nth(19));
  await details.rows.nth(17).click();
  await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  const focused = details.rows.and(page.locator(':focus'));
  await expect(focused).toHaveCount(1);
  await expect(focused).toBeInViewport();
});

test('a press outside and a swipe down close the merchant’s sheet', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {row, details} = await openRow(page);
  await page.mouse.click(195, 4);
  await expect(details.root).toHaveCount(0);
  await expect(row).toBeFocused();
  await row.click();
  await expect(details.name(BURGER)).toBeVisible();
  await swipeDrawerDown(page, details.root);
  await expect(page).toHaveURL(CATEGORY);
});

test('a window that crosses 1000 px keeps the merchant open with its interval, and closing it still returns to its row', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  const {row, details} = await openRow(page);
  await details.interval('Year').click();
  await expect(details.reading).toHaveText(/^2026, so far/);
  await page.setViewportSize({width: 900, height: 800});
  await expect(details.root).toHaveRole('dialog');
  await expect(details.interval('Year')).toHaveAttribute('aria-selected', 'true');
  await expect(details.reading).toHaveText(/^2026, so far/);
  await page.setViewportSize({width: 1280, height: 800});
  await expect(details.root).not.toHaveRole('dialog');
  await expect(details.interval('Year')).toHaveAttribute('aria-selected', 'true');
  await details.close.click();
  await expect(row).toBeFocused();
});

for (const width of [390, 1280]) {
  test(`at ${width}px a merchant opened by its link is there before the list, and closing it stays on the category and puts the focus on its row once that is listed`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    const id = await merchantIdOf(page, BURGER);
    await page.goto('/upcoming');
    const list = await holdRequests(page, /\/merchants\?/);
    await page.goto(`${CATEGORY}&merchant=${id}`);
    const details = merchantPanel(page);
    await expect(details.name(BURGER)).toBeVisible();
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(CATEGORY);
    await expect(merchantRow(page)).toHaveCount(0);
    list();
    await expect(merchantRow(page)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL('/upcoming');
    await page.goForward();

    await merchantRow(page).click();
    await expect(details.name(BURGER)).toBeVisible();
    await page.reload();
    await expect(details.name(BURGER)).toBeVisible();
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(CATEGORY);
  });
}

for (const width of [390, 1280]) {
  test(`at ${width}px a merchant’s link opens it over a period without data, and over a category that failed to load`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    const merchant = await merchantIdOf(page, BURGER);
    const details = merchantPanel(page);
    await page.goto(
      `/trends/categories/EATING_OUT?interval=month&period=2026-07-01&merchant=${merchant}`,
    );
    await expect(details.name(BURGER)).toBeVisible();
    await expect(page.getByText('No data this far back')).toBeAttached();
    await rateLimited(page, /\/bank-transactions\/breakdown\?/, {
      body: {statusCode: 429, message: 'Too Many Requests'},
    });
    await page.goto(`${CATEGORY}&merchant=${merchant}`);
    await expect(details.name(BURGER)).toBeVisible();
    await expect(page.getByText("Couldn't load this category")).toBeAttached();
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page.getByText("Couldn't load this category")).toBeVisible();
  });
}

for (const width of [320, 390, 1000]) {
  test(`at ${width}px with 150% text nothing in the merchant moves while its parts load`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    const releaseMerchant = await holdRequests(page, /\/merchants\/(?!ranking)[^/?]+$/);
    const releasePeriods = await holdRequests(page, /\/merchants\/[^/]+\/periods/);
    const releaseRows = await holdRequests(page, '**/bank-transactions?**', {
      when: (request) => new URL(request.url()).searchParams.has('filter[merchantGroup]'),
    });
    const id = await merchantIdOf(page, BURGER);
    await page.goto(CATEGORY);
    await atLargeText(page, async () => {
      await merchantRow(page).click();
      const details = merchantPanel(page);
      const labels = details.root.locator('dl dt').filter({visible: true});
      try {
        await expect(details.root.getByRole('status', {name: 'Loading merchant'})).toBeVisible();
        await animationsSettled(details.root);
        const waiting = (await Promise.all((await allOf(labels)).map(boxOf))).map(({y}) => y);
        const firstRow = details.root.locator('[data-bone-row]').first();
        const rowAwaited = await boxOf(firstRow);
        releaseMerchant();
        await expect(details.name(BURGER)).toBeVisible();
        expect(layoutShifts(rowAwaited, await boxOf(firstRow))).toEqual([]);
        const shown = (await Promise.all((await allOf(labels)).map(boxOf))).map(({y}) => y);
        expect(layoutShifts(waiting, shown)).toEqual([]);

        const parts = async () => ({
          name: await boxOf(details.name(BURGER)),
          chart: await boxOf(details.overTime),
          list: await boxOf(details.transactions.getByRole('heading')),
        });
        const loading = await parts();
        releasePeriods();
        await expect(details.chart).toBeVisible();
        expect(layoutShifts(loading, await parts())).toEqual([]);
        releaseRows();
        await expect(details.items).toHaveCount(10);
        expect(layoutShifts(loading, await parts())).toEqual([]);
      } finally {
        releaseMerchant();
        releasePeriods();
        releaseRows();
      }
      await expect(page).toHaveURL(new RegExp(id));
      const [heading, week] = [
        await boxOf(details.overTime.getByRole('heading', {name: 'Over time'})),
        await boxOf(details.interval('Week')),
      ];
      expect(week.y).toBeGreaterThanOrEqual(heading.y + heading.height);
      const {x, width: room} = await boxOf(
        details.root.getByRole('group', {name: 'Merchant', exact: true}),
      );
      const parts = details.root.locator('dt, dd, h2, h3, a, button').filter({visible: true});
      const ends = (await Promise.all((await allOf(parts)).map(boxOf))).map(
        (box) => box.x + box.width,
      );
      expect(Math.max(...ends)).toBeLessThanOrEqual(x + room);
    });
  });
}

test('the chart and the list of a merchant fail apart, each with its own Try again', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  let failing = true;
  await rateLimited(page, /\/merchants\/[^/]+\/periods/, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  const {details} = await openRow(page);
  await expect(details.items).toHaveCount(10);
  await expect(details.overTime.getByText("Couldn't load spending over time")).toBeVisible();
  failing = false;
  await details.overTime.getByRole('button', {name: 'Try again'}).click();
  await expect(details.chart).toBeVisible();
});

test('Back returns to a transaction’s row when the chart fails, and a chart that loads later leaves the reader’s place', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  let failing = true;
  await rateLimited(page, /\/merchants\/[^/]+\/periods/, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  const details = await openByLink(page);
  const again = details.overTime.getByRole('button', {name: 'Try again'});
  await expect(again).toBeVisible();
  await wheelTo(details.root, details.rows.nth(19));
  await animationsSettled(details.root);
  const opened = details.rows.nth(17);
  await openAndGoBack(page, opened);
  await expect(opened).toBeInViewport();
  await wheelTo(details.root, again, -400);
  failing = false;
  const place = await boxOf(details.overTime);
  await again.click();
  await expect(details.chart).toBeVisible();
  expect(layoutShifts(place, await boxOf(details.overTime))).toEqual([]);
});

for (const [width, size, atSize, income] of [
  [390, 'usual', atUsualText, '2150.00'],
  [390, '150%', atLargeText, '2150.00'],
  [320, '150%', atLargeText, '2150.00'],
  [1440, '150%', atLargeText, '98765432.10'],
] as const) {
  for (const received of [[], ['2026-07-03', '2026-08-03', '2026-09-03']])
    test(`at ${width}px with ${size} text the chart of a merchant ${received.length > 0 ? 'with' : 'without'} income keeps its room by week, month and year, and its table fits`, async ({
      page,
      bankData,
    }) => {
      await bankData(
        fetchedToday(
          received.map((date) => burgerPayment(date, income, BURGER, {category: 'INCOME'})),
        ),
      );
      await page.setViewportSize({width, height: 844});
      const {details} = await openRow(page);
      await atSize(page, async () => {
        const places = async () => ({
          chart: await boxOf(details.chart),
          list: await boxOf(details.transactions),
        });
        await expect(details.chart).toBeVisible();
        await animationsSettled(details.root);
        await wheelTo(details.root, details.interval('Week'), 200);
        // Playwright: a click first scrolls its target clear of the scroll padding, which a mouse doesn't.
        await details.interval('Week').click({trial: true});
        const byMonth = await places();
        for (const interval of ['Week', 'Year', 'Month'] as const) {
          await details.interval(interval).click();
          await expect(details.interval(interval)).toHaveAttribute('aria-selected', 'true');
          await expect(details.chart).toBeVisible();
          expect(layoutShifts(byMonth, await places())).toEqual([]);
        }
        await details.openTable.click();
        await expect(details.table.getByRole('columnheader')).toHaveText([
          'Month',
          'Spent',
          ...(received.length > 0 ? ['Received'] : []),
          'Transactions',
        ]);
        await animationsSettled(details.root);
        expect(await wordsOutsideCells(details.table)).toEqual([]);
        const [table, count] = await Promise.all([
          boxOf(details.table),
          boxOf(details.table.getByRole('columnheader', {name: 'Transactions'})),
        ]);
        expect(count.x + count.width).toBeCloseTo(table.x + table.width, 0);
      });
    });
}
