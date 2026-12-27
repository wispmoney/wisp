import type {Page} from '@playwright/test';

import {
  BURGER,
  MERCHANTS_NOW,
  burgerPayment,
  fetchedToday,
} from '../../data/merchant-bank-data.data';
import {expect, merchantPanel, test} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  layoutShifts,
  swipeDrawerDown,
} from '../../utils/layout';
import {merchantIdOf} from '../../utils/trends';
import {wheelTo} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const CATEGORY = '/trends/categories/EATING_OUT?period=all';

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

async function openRow(page: Page) {
  await page.goto(CATEGORY);
  const row = merchantRow(page);
  await wheelTo(page.getByRole('main'), row, 200);
  const place = await boxOf(row);
  await row.click();
  const details = merchantPanel(page);
  await expect(details.name(BURGER)).toBeVisible();
  await animationsSettled(details.root);
  return {row, place, details};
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

  test(`at ${width}px a transaction opened from the merchant is returned to by Back, in the same place`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 700});
    const {details} = await openRow(page);
    await details.interval('Year').click();
    const opened = details.rows.nth(17);
    await wheelTo(details.root, details.rows.nth(19), 300);
    await animationsSettled(details.root);
    const place = await boxOf(opened);
    await opened.click();
    await expect(page).toHaveURL(/\/transactions\?.*transactionId=/);
    await page.goBack();
    await expect(opened).toBeFocused();
    await animationsSettled(details.root);
    expect(layoutShifts(place, await boxOf(opened))).toEqual([]);
    await expect(details.interval('Year')).toHaveAttribute('aria-selected', 'true');
    await details.close.click();
    await expect(details.root).toHaveCount(0);
    await expect(page).toHaveURL(CATEGORY);
  });
}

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

test('a merchant opened by its link is there at once, and closing it stays on the category', async ({
  page,
}) => {
  await page.goto(`${CATEGORY}&merchant=${await merchantIdOf(page, BURGER)}`);
  const details = merchantPanel(page);
  await expect(details.name(BURGER)).toBeVisible();
  await details.close.click();
  await expect(details.root).toHaveCount(0);
  await expect(page).toHaveURL(CATEGORY);
  await expect(merchantRow(page)).toBeFocused();
});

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
        const waiting = (await Promise.all((await labels.all()).map(boxOf))).map(({y}) => y);
        releaseMerchant();
        await expect(details.name(BURGER)).toBeVisible();
        const shown = (await Promise.all((await labels.all()).map(boxOf))).map(({y}) => y);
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
      const ends = (await Promise.all((await parts.all()).map(boxOf))).map(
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
