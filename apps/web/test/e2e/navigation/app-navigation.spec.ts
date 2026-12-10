import type {BankTransaction} from '@wisp/contracts';

import {
  HOME_REVIEW_COUNTS,
  mockSyntheticHome,
  monthTransactions,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';

test.describe('the Transactions count away from Home', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  for (const {uncategorized, text} of [
    {uncategorized: 3, text: '3'},
    {uncategorized: 120, text: '99+'},
  ]) {
    test(`shows ${text} uncategorized as a quiet count at the item's end`, async ({page}) => {
      await mockSyntheticHome(page, {reviewCounts: {...HOME_REVIEW_COUNTS, uncategorized}});
      await mockJson(page, '**/bank-connections/aspsps', []);
      await page.goto('/accounts');
      const link = page
        .getByRole('navigation', {name: 'Primary'})
        .first()
        .getByRole('link', {name: `Transactions, ${uncategorized} uncategorized`});
      const count = link.getByText(text, {exact: true});
      const label = link.getByText('Transactions', {exact: true});
      const [countBox, labelBox, linkBox] = await Promise.all([
        boxOf(count),
        boxOf(label),
        boxOf(link),
      ]);
      // Plain text, smaller than the label and with no fill, ending where the item's padding starts.
      const look = (locator: typeof count) =>
        locator.evaluate((element) => {
          const style = getComputedStyle(element);
          return {size: parseFloat(style.fontSize), fill: style.backgroundColor};
        });
      const [countLook, labelLook] = await Promise.all([look(count), look(label)]);
      expect(countLook.fill).toBe('rgba(0, 0, 0, 0)');
      expect(countLook.size).toBeLessThan(labelLook.size);
      expect(countBox.x).toBeGreaterThan(labelBox.x + labelBox.width);
      expect(linkBox.x + linkBox.width - (countBox.x + countBox.width)).toBeLessThanOrEqual(12);
    });
  }

  test('refreshes every five minutes, and right after a review on that page', async ({page}) => {
    await mockSyntheticHome(page, {clock: 'installed'});
    const [transaction] = monthTransactions('2026-10', 1).transactions;
    let saved: BankTransaction = {...transaction, category: null, categoryStatus: 'FAILED'};
    let reviewed = false;
    let reads = 0;
    await page.route('**/bank-transactions/review-counts', (route) => {
      reads++;
      return fulfillJson(
        route,
        reviewed
          ? {...HOME_REVIEW_COUNTS, categorizationFailed: 0, uncategorized: 2}
          : HOME_REVIEW_COUNTS,
      );
    });
    await page.route(`**/bank-transactions/${transaction.id}`, (route) =>
      fulfillJson(route, saved),
    );
    await page.route(`**/bank-transactions/${transaction.id}/category-impact?**`, (route) =>
      fulfillJson(route, {action: 'APPLY', category: 'TRAVEL', total: 0, transactions: []}),
    );
    await page.route(`**/bank-transactions/${transaction.id}/category`, (route) => {
      reviewed = true;
      saved = {...saved, category: 'TRAVEL', categoryStatus: 'COMPLETED', categorySource: 'MANUAL'};
      return fulfillJson(route, saved);
    });

    await mockJson(page, '**/bank-connections/aspsps', []);

    await page.goto('/accounts');
    const nav = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(nav.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expect.poll(() => reads).toBe(1);
    await page.clock.runFor(4 * 60_000);
    expect(reads).toBe(1);
    await page.clock.runFor(61_000);
    await expect.poll(() => reads).toBe(2);

    await page.goto(`/transactions?transactionId=${transaction.id}`);
    await page.getByRole('combobox', {name: 'Transaction category'}).click();
    await page.getByRole('option', {name: 'Travel', exact: true}).click();
    await expect(page.getByRole('combobox', {name: 'Transaction category'})).toHaveText('Travel');
    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', {name: 'Transactions, 2 uncategorized'})).toBeVisible();
  });
});

test.describe('the Wisp mark', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('the phone header mark is 28px inside a 44px home link, centred in its 48px row', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockSyntheticHome(page);
    await page.goto('/insights');
    const header = await boxOf(page.getByRole('banner'));
    const link = page.getByRole('banner').getByRole('link', {name: 'Wisp home'});
    const target = await boxOf(link);
    const mark = await boxOf(link.locator('svg'));
    expect(target).toMatchObject({width: 44, height: 44});
    expect(mark).toMatchObject({width: 28, height: 28});
    expect(header.height).toBe(48);
    expect(Math.abs(mark.y + mark.height / 2 - (header.y + 24))).toBeLessThanOrEqual(1);

    await link.click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
  });

  test('the sidebar shows the logo lockup in a 36px home link, and the symbol alone in the same place when collapsed, where it expands the sidebar', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockSyntheticHome(page);
    await page.goto('/insights');
    const sidebar = page.getByTestId('app-sidebar');
    const link = sidebar.getByRole('link', {name: 'Wisp home'});
    const [target, symbol, wordmark] = await Promise.all([
      boxOf(link),
      boxOf(link.locator('svg').first()),
      boxOf(link.locator('svg').nth(1)),
    ]);
    expect(target.height).toBe(36);
    expect(symbol).toMatchObject({width: 24, height: 24});
    // The master lockup in its units: the symbol 918.74 wide, then a 290.66 gap and the 1915-wide wordmark, its
    // box level with the symbol's.
    const unit = symbol.width / 918.74;
    expect(Math.abs(wordmark.x - (symbol.x + symbol.width) - 290.66 * unit)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(wordmark.width - 1915 * unit)).toBeLessThanOrEqual(0.5);
    expect({y: wordmark.y, height: wordmark.height}).toEqual({y: symbol.y, height: symbol.height});

    await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
    const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
    await expect.poll(async () => await boxOf(expand)).toMatchObject({width: 36, height: 36});
    expect(await boxOf(expand.locator('svg').first())).toEqual(symbol);

    await expand.click();
    await link.click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
  });

  test('auth pages show the mark at 48px', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.route('**/accounts/me', (route) =>
      fulfillJson(route, {message: 'Unauthorized'}, 401),
    );
    await page.goto('/login');
    const mark = await boxOf(page.getByRole('link', {name: 'Wisp home'}).locator('svg'));
    expect(mark.width).toBe(48);
    expect(mark.height).toBe(48);
  });
});
