import type {Page} from '@playwright/test';

import {HOME_NOW, cashFlowBankData} from '../../data/home-bank-data.data';
import {GYM, periodListsBankData} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {
  byCategory,
  choosePeriod,
  spentFigure as figure,
  listedDates,
  openInsights,
} from '../../utils/insights';
import {boxOf, expectLoaded} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

const oneOffs = (page: Page) => page.getByRole('region', {name: 'One-off purchases'});
const changes = (page: Page) => page.getByRole('region', {name: 'Recurring changes'});

test('a month lists its biggest one-off purchases and what changed in its bills, each opening its own details, and a year its purchases alone', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await openInsights(page, bankData, periodListsBankData(), '/insights?period=2026-03');

  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Desk20 Mar · Shopping€240.40',
    'Example Watch22 Mar · Uncategorized€200.00',
    'Example Lamp24 Mar · Uncategorized€150.00',
  ]);
  const uncategorized = oneOffs(page)
    .getByRole('listitem')
    .filter({hasText: 'Example Watch'})
    .getByText('Uncategorized', {exact: true});
  await expect(uncategorized).toHaveClass(/text-warning/);
  await expect(oneOffs(page).locator('.text-warning', {hasText: 'Uncategorized'})).toHaveCount(1);
  await expect(changes(page).getByRole('listitem')).toHaveText([
    'Example Mobile went up €2.50€15.00 since 14 Mar',
    'Example Streaming and Television went down €3.00€9.00 since 2 Mar',
    'New recurring payment: Example Gym€30.50 · first on 20 Mar',
  ]);
  const split = await boxOf(byCategory(page));
  for (const section of [oneOffs(page), changes(page)]) {
    const {x, width} = await boxOf(section);
    expect({x, width}).toEqual({x: split.x, width: split.width});
  }

  await oneOffs(page)
    .getByRole('link', {name: /^Example Desk/})
    .click();
  await expect(page).toHaveURL(/\/transactions\?transactionId=/);
  await expect(
    page.getByRole('complementary').getByRole('heading', {name: 'Example Desk'}),
  ).toBeVisible();
  await page.goBack();
  await changes(page)
    .getByRole('link', {name: new RegExp(GYM)})
    .click();
  await expect(page.getByRole('complementary').getByRole('heading', {name: GYM})).toBeVisible();
  await expect(page).toHaveURL(/\/recurring\?series=/);
  await page.goBack();
  await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
  const month = page.getByRole('link', {name: 'Every transaction in March'});
  expect(await listedDates(page, () => month.click())).toEqual(['2026-03-01', '2026-03-31']);
  await page.goBack();

  await choosePeriod(page, 'March 2026', 'All of 2026');
  await expect(page).toHaveURL('/insights?period=2026');
  await expect(oneOffs(page).getByRole('listitem')).toHaveText([
    'Example Airline12 Jun · Travel€1,500.00',
    'Example Desk20 Mar · Shopping€240.40',
    'Example Watch22 Mar · Uncategorized€200.00',
  ]);
  await expect(changes(page)).toHaveCount(0);
  const year = page.getByRole('link', {name: 'Every transaction in 2026'});
  expect(await listedDates(page, () => year.click())).toEqual(['2026-01-01', '2026-12-31']);
});

test('a month with no one-off purchase and no change in its bills shows neither section', async ({
  page,
  bankData,
}) => {
  const answered = Promise.all(
    [/\/one-off-purchases\?.*period=2026-10-01/, /\/recurring-series\/changes\?month=2026-10/].map(
      (read) => page.waitForResponse(read),
    ),
  );
  await openInsights(
    page,
    bankData,
    cashFlowBankData({spending: () => ({HOUSING_AND_UTILITIES: 1200})}),
    '/insights?period=2026-10',
  );
  await answered;
  await expect(figure(page)).toContainText('€1,200');
  await expectLoaded(page);
  await expect(page.getByRole('link', {name: 'Every transaction in October'})).toBeVisible();
  await expect(oneOffs(page)).toHaveCount(0);
  await expect(changes(page)).toHaveCount(0);
});

for (const {name, read} of [
  {name: 'one-off purchases', read: '**/bank-transactions/one-off-purchases?**'},
  {name: 'recurring changes', read: '**/recurring-series/changes?**'},
])
  test(`${name} that fail to load say so beside the rest of the month, and Try again fills them in`, async ({
    page,
    bankData,
  }) => {
    await bankData(periodListsBankData());
    await page.clock.setFixedTime(HOME_NOW);
    let failing = true;
    await page.route(read, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto('/insights?period=2026-03');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(`Couldn't load ${name}`);
    expect(await countAfterToasts(page, page.getByText(`Couldn't load ${name}`))).toBe(1);
    await expect(figure(page)).toContainText('€1,');
    failing = false;
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(alert).toHaveCount(0);
    await expect(oneOffs(page).getByRole('listitem')).toHaveCount(3);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
  });

for (const {width, by, count} of [
  {width: 1440, by: 'category', count: 5},
  {width: 390, by: 'category', count: 5},
  {width: 1440, by: 'merchant', count: 7},
  {width: 390, by: 'merchant', count: 7},
  {width: 1440, by: 'tag', count: 2},
  {width: 390, by: 'tag', count: 2},
])
  test(`at ${width}px the headings stand where they were while the next visit by ${by} loads, and each figure waits for its own answer`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const grouped = page.getByRole('region', {name: `By ${by}`});
    const list = grouped.getByRole('listitem');
    await openInsights(page, bankData, periodListsBankData(), `/insights?period=2026-03&by=${by}`);
    await expect(list).toHaveCount(count);
    await expect(changes(page).getByRole('listitem')).toHaveCount(3);
    const places = async () => {
      const [list, heading, purchases, bills, all] = await Promise.all([
        boxOf(grouped),
        boxOf(grouped.getByRole('heading')),
        boxOf(oneOffs(page).getByRole('heading')),
        boxOf(changes(page).getByRole('heading')),
        boxOf(page.getByRole('link', {name: 'Every transaction in March'})),
      ]);
      return {height: list.height, tops: [heading.y, purchases.y, bills.y, all.y]};
    };
    const loaded = await places();

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    for (const read of [
      '**/bank-transactions/period-spending?**',
      '**/merchants/ranking?**',
      '**/tags/spending?**',
      '**/bank-transactions/one-off-purchases?**',
      '**/recurring-series/changes?**',
    ])
      await page.route(read, async (route) => {
        await held;
        await route.fallback();
      });
    try {
      await page.reload();
      await expect(figure(page)).toHaveAttribute('aria-busy', 'true');
      await expect(figure(page)).toHaveText('Spent');
      expect(await places()).toEqual(loaded);
    } finally {
      release();
    }
    await expect(list).toHaveCount(count);
    expect(await places()).toEqual(loaded);
  });
