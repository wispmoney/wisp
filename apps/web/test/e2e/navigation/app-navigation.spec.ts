import type {BankTransaction} from '@wisp/contracts';

import {
  HOME_REVIEW_COUNTS,
  mockSyntheticHome,
  monthTransactions,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {boxOf, expectTheme, storeTheme} from '../../utils/layout';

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
      const count = link.getByText(text, {exact: true}).filter({visible: true});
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

  for (const theme of ['light', 'dark'] as const) {
    test(`the top bar shows the ${theme} wordmark 35px high at the page edge, a link to Home, and no mark below 1000px`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height: 900});
      await storeTheme(page, theme);
      await mockSyntheticHome(page);
      await page.goto('/trends');
      await expectTheme(page, theme);
      const link = page.getByTestId('app-top-bar').getByRole('link', {name: 'Wisp home'});
      const shown = link.locator('img').filter({visible: true});
      await expect(shown).toHaveCount(1);
      expect(await shown.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(
        0,
      );
      const [mark, bar] = await Promise.all([boxOf(shown), boxOf(page.getByTestId('app-top-bar'))]);
      expect({x: mark.x, height: mark.height}).toEqual({x: 64, height: 35});
      expect(Math.abs(mark.y + mark.height / 2 - (bar.height - 1) / 2)).toBeLessThanOrEqual(0.5);
      const other = await link.locator('img').filter({visible: false}).getAttribute('src');
      expect(await shown.getAttribute('src')).not.toBe(other);

      await link.click();
      await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
      await page.setViewportSize({width: 999, height: 900});
      await expect(link).toBeHidden();
    });
  }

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
