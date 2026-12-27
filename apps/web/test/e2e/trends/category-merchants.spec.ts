import type {Page} from '@playwright/test';
import type {BankTransactionCategory, ScopedBankTransactionBreakdown} from '@wisp/contracts';

import {HOME_NOW, cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {manyMarkets, withRows} from '../../data/spending-bank-data.data';
import {expect, merchantPanel, test} from '../../fixtures';
import {bankSync, fulfillJson, holdRequests, rateLimited} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {boxOf, setTextSize, wheelPage} from '../../utils/layout';
import {categoryPeriods, openTrends} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const GROCERIES = '/trends/categories/GROCERIES';

const merchantList = (page: Page) => {
  const region = page.getByRole('region', {name: 'Top merchants'});
  return {
    region,
    rows: region.getByRole('listitem'),
    more: region.getByRole('button', {
      name: /^(All [\d,]+ merchants|Loading…|Couldn't load them\. Try again)$/,
    }),
  };
};

for (const [width, scroller] of [
  [390, 'main'],
  [1000, '[data-side-scroller]'],
  [1480, '[data-side-scroller]'],
] as const)
  test(`at ${width}px the line under the six merchants opens the rest in place, which grows near its end and stays open after a merchant, and another period starts with six`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await openTrends(page, bankData, manyMarkets(), `${GROCERIES}?interval=year&period=2026-01-01`);
    const {region, rows, more} = merchantList(page);
    await expect(rows).toHaveCount(6);
    await expect(more).toHaveAccessibleName('All 121 merchants');
    const [heading, sixth] = [region.getByRole('heading'), rows.nth(5)];
    const places = async () => [await boxOf(heading), await boxOf(sixth)];
    await more.focus();
    const before = await places();
    const rest = await holdRequests(page, '**/merchants?**');
    try {
      await page.keyboard.press('Enter');
      await expect(more).toHaveAccessibleName('Loading…');
      await expect(rows).toHaveCount(6);
      expect(await places()).toEqual(before);
    } finally {
      rest();
    }
    await expect(rows).toHaveCount(50);
    await expect(more).toHaveCount(0);
    expect(await places()).toEqual(before);
    await expect(rows.nth(6).getByRole('link')).toBeFocused();

    const over = page.locator(scroller);
    await wheelPage(over, 2500);
    await expect(rows).toHaveCount(100);
    await wheelPage(over, 3000);
    await expect(rows).toHaveCount(121);

    const opened = rows.nth(60).getByRole('link');
    await opened.hover();
    const place = await boxOf(opened);
    await opened.click();
    const merchant = merchantPanel(page);
    await merchant.close.click();
    await expect(opened).toBeFocused();
    await expect(rows).toHaveCount(121);
    expect((await boxOf(opened)).y).toBeCloseTo(place.y, 0);

    await categoryPeriods(page).getByRole('tab').filter({hasText: 'All'}).click();
    await expect(more).toHaveAccessibleName('All 121 merchants');
    await expect(rows).toHaveCount(6);
  });

test('six merchants have no line under them, and a merchant that only refunded is neither listed nor counted', async ({
  page,
  bankData,
}) => {
  const shops = (names: string, category: BankTransactionCategory) => [
    ...[...names].map((name, index) =>
      paid('2026-10-15', `-${index + 1}.00`, `Example Shop ${name}`, category),
    ),
    paid('2026-10-16', '5.00', 'Example Refunds', category),
  ];
  await openTrends(
    page,
    bankData,
    withRows(cashFlowBankData(), ...shops('ABCDE', 'TRAVEL'), ...shops('ABCDEF', 'HEALTH')),
    '/trends/categories/TRAVEL',
  );
  const {rows, more} = merchantList(page);
  await expect(rows).toHaveCount(6);
  await expect(more).toHaveCount(0);

  await page.goto('/trends/categories/HEALTH');
  await expect(more).toHaveAccessibleName('All 7 merchants');
  await more.click();
  await expect(rows).toHaveCount(7);
  await expect(rows.last()).toContainText('Example Shop A');
  await expect(more).toHaveCount(0);
});

const FAILED = "Couldn't load them. Try again";

for (const [width, text] of [
  [390, '100%'],
  [320, '150%'],
] as const)
  test(`at ${width}px and ${text} text the rest of the merchants that cannot load says so in the line itself, moving nothing, and a press on it opens them`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await setTextSize(page, text);
    await openTrends(page, bankData, manyMarkets(), GROCERIES);
    const {region, rows, more} = merchantList(page);
    const transactions = page.getByRole('region', {name: 'Transactions'});
    await expect(transactions.getByRole('listitem').first()).toBeVisible();
    await more.focus();
    const places = async () => [await boxOf(rows.nth(5)), (await boxOf(transactions)).y];
    const before = await places();
    let failing = true;
    await rateLimited(page, '**/merchants?**', {when: () => failing});
    await more.click();
    await expect(region.getByRole('alert')).toHaveText("Couldn't load all merchants.");
    await expect(more).toHaveAccessibleName(FAILED);
    await expect(more).toBeFocused();
    expect(await places()).toEqual(before);
    failing = false;
    await more.click();
    await expect(rows).toHaveCount(50);
    await expect(more).toHaveCount(0);
    await expect(rows.nth(6).getByRole('link')).toBeFocused();
  });

test('pressed offline the line says it failed, and back online the merchants open with focus on the first new one', async ({
  page,
  context,
  bankData,
}) => {
  await openTrends(page, bankData, manyMarkets(), GROCERIES);
  const {rows, more} = merchantList(page);
  await expect(more).toBeVisible();
  await context.setOffline(true);
  await more.click();
  await expect(more).toHaveAccessibleName(FAILED);
  await context.setOffline(false);
  await expect(rows).toHaveCount(50);
  await expect(rows.nth(6).getByRole('link')).toBeFocused();
});

test('on a phone, a reload with the list open keeps its room while it loads and when it fails, so the transactions under it stay in place', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const shops = [...'ABCDEFGHIJKL'].map((name) =>
    paid('2026-10-15', '-5.00', `Example Shop ${name}`, 'TRAVEL'),
  );
  await openTrends(
    page,
    bankData,
    withRows(cashFlowBankData(), ...shops),
    '/trends/categories/TRAVEL',
  );
  const {region, rows, more} = merchantList(page);
  const transactions = page.getByRole('region', {name: 'Transactions'});
  await more.click();
  await expect(rows).toHaveCount(13);
  const rest = await holdRequests(page, /\/merchants\?.*limit=50/);
  const above = async () => (await boxOf(transactions)).y - (await boxOf(region)).y;
  try {
    await page.reload();
    await expect(transactions.getByRole('listitem').first()).toBeVisible();
    await expect(rows).toHaveCount(6);
    const waiting = await above();
    rest();
    await expect(rows).toHaveCount(13);
    expect(await above()).toBeCloseTo(waiting, 0);
    let failing = true;
    await rateLimited(page, /\/merchants\?.*limit=50/, {when: () => failing});
    await page.reload();
    await expect(more).toHaveAccessibleName(FAILED);
    expect(await above()).toBeCloseTo(waiting, 0);
    failing = false;
    await more.click();
    await expect(rows).toHaveCount(13);
    expect(await above()).toBeCloseTo(waiting, 0);
  } finally {
    rest();
  }
});

test('in a low window another period starts its merchants at the top', async ({page, bankData}) => {
  await page.setViewportSize({width: 1000, height: 500});
  await openTrends(page, bankData, manyMarkets(), `${GROCERIES}?interval=year&period=2026-01-01`);
  const {rows, more} = merchantList(page);
  await more.click();
  await expect(rows).toHaveCount(50);
  await wheelPage(page.locator('[data-side-scroller]'), 2500);
  await expect(rows.first()).not.toBeInViewport();
  await categoryPeriods(page).getByRole('tab').filter({hasText: 'All'}).click();
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toBeInViewport({ratio: 1});
});

test('when a later day is counted, the open merchants stay with their focus until the new ones are there', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1480, height: 844});
  await bankData(
    withRows(manyMarkets(), paid('2026-11-05', '-400.00', 'Example Newcomer', 'GROCERIES')),
  );
  await page.clock.install({time: HOME_NOW});
  let through = '2026-11-04';
  await bankSync(page, '**/bank-transactions/breakdown?**', async (route) => {
    const response = await route.fetch();
    const answer = (await response.json()) as ScopedBankTransactionBreakdown;
    await fulfillJson<ScopedBankTransactionBreakdown>(
      route,
      {...answer, scope: {...answer.scope, through}},
      response,
    );
  });
  await page.goto(GROCERIES);
  const {region, rows, more} = merchantList(page);
  await more.click();
  await expect(rows).toHaveCount(50);
  await wheelPage(page.locator('[data-side-scroller]'), 2500);
  await expect(rows).toHaveCount(100);
  await wheelPage(page.locator('[data-side-scroller]'), 3000);
  await expect(rows).toHaveCount(121);
  const read = region.getByRole('link', {name: /^Example Market 041/});
  await read.focus();
  const next = await holdRequests(page, /\/merchants\?.*to=2026-11-05/);
  try {
    through = '2026-11-05';
    await skipClock(page, 31_000);
    await expect.poll(() => next.held.length).toBeGreaterThan(1);
    await expect(rows).toHaveCount(121);
    await expect(read).toBeFocused();
  } finally {
    next();
  }
  await expect(region).toContainText('Example Newcomer');
  await expect(rows).toHaveCount(122);
  await expect(read).toBeFocused();
});

test('a period that starts on the same day as another shows none of its merchants while its own load', async ({
  page,
  bankData,
}) => {
  const shops = [...'ABCDEFGH'].map((name) =>
    paid('2025-01-15', '-5.00', `Example Shop ${name}`, 'GROCERIES'),
  );
  await openTrends(
    page,
    bankData,
    withRows(cashFlowBankData({firstMonth: '2025-01'}), ...shops),
    `${GROCERIES}?interval=year&period=2025-01-01`,
  );
  const {region, rows, more} = merchantList(page);
  await more.click();
  await expect(rows).toHaveCount(9);
  const own = await holdRequests(page, '**/merchants?**');
  try {
    await categoryPeriods(page).getByRole('tab', {name: 'All'}).click();
    await expect.poll(() => own.held.length).toBeGreaterThan(0);
    await expect(region.getByRole('group')).toHaveText('Loading merchants');
    await expect(rows).toHaveCount(0);
    await expect(more).toHaveCount(0);
  } finally {
    own();
  }
  await expect(rows).toHaveCount(6);
});
