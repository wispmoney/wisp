import type {BankTransactionCategoryUpdate, TestBankTransactionInput} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  sidebar,
  test,
  transactionDetails,
} from '../../fixtures';
import {runClock} from '../../utils/clock';
import {boxOf, expectTheme, storeTheme} from '../../utils/layout';
import {chooseCategory} from '../../utils/transaction-details';

test.use({timezoneId: 'Europe/Amsterdam'});

const uncategorizedRows = (count: number): TestBankTransactionInput[] =>
  Array.from({length: count}, (_, index) => ({
    amount: `-${10 + index}.00`,
    bookingDate: '2026-10-05',
    description: `Example Shop ${index + 1}`,
    category: null,
    categoryStatus: 'FAILED',
  }));

test.describe('the Transactions count away from Home', () => {
  for (const {uncategorized, text} of [
    {uncategorized: 3, text: '3'},
    {uncategorized: 120, text: '99+'},
  ]) {
    test(`shows ${text} uncategorized as a quiet count at the item's end`, async ({
      page,
      bankData,
    }) => {
      await bankData({accounts: [{transactions: uncategorizedRows(uncategorized)}]});
      await page.setViewportSize({width: 1440, height: 900});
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

  test('refreshes every five minutes', async ({page, bankData}) => {
    const {bankAccounts} = await bankData({accounts: [{transactions: uncategorizedRows(3)}]});
    const [transactionId] = bankAccounts[0].transactionIds;
    await page.clock.install({time: new Date('2026-11-05T12:00:00Z')});
    let reads = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/bank-transactions/review-counts') reads++;
    });

    await page.goto('/accounts');
    const nav = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(nav.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expect.poll(() => reads).toBe(1);
    const categorized = await page.request.patch(
      `${API_URL}/bank-transactions/${transactionId}/category`,
      {
        data: {category: 'GROCERIES'} satisfies BankTransactionCategoryUpdate,
        headers: APP_ORIGIN_HEADERS,
      },
    );
    expect(categorized.status()).toBe(200);
    await runClock(page, 4 * 60_000);
    expect(reads).toBe(1);
    await expect(nav.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await runClock(page, 61_000);
    await page.clock.resume();
    const refreshed = nav.getByRole('link', {name: 'Transactions, 2 uncategorized'});
    await expect(refreshed.getByText('2', {exact: true}).filter({visible: true})).toBeVisible();
    expect(reads).toBe(2);
  });

  test('refreshes right after a review on the Transactions page', async ({page, bankData}) => {
    const {bankAccounts} = await bankData({accounts: [{transactions: uncategorizedRows(3)}]});
    const [transactionId] = bankAccounts[0].transactionIds;

    await page.goto(`/transactions?transactionId=${transactionId}`);
    const nav = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(nav.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await chooseCategory(page, 'Travel');
    const details = transactionDetails(page);
    await details.update.click();
    await expect(details.category).toContainText('Travel');
    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', {name: 'Transactions, 2 uncategorized'})).toBeVisible();
  });
});

test.describe('the Wisp mark', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`the top bar shows the ${theme} wordmark 35px high at the page edge, a link to Home, and no mark below 1000px`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width: 1280, height: 900});
      await storeTheme(page, theme);
      await page.goto('/trends');
      await expectTheme(page, theme);
      const {topBar, wordmark} = sidebar(page);
      const shown = wordmark.locator('img').filter({visible: true});
      await expect(shown).toHaveCount(1);
      await expect
        .poll(() => shown.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      const [mark, bar] = await Promise.all([boxOf(shown), boxOf(topBar)]);
      expect({x: mark.x, height: mark.height}).toEqual({x: 64, height: 35});
      expect(Math.abs(mark.y + mark.height / 2 - (bar.height - 1) / 2)).toBeLessThanOrEqual(0.5);
      const other = await wordmark.locator('img').filter({visible: false}).getAttribute('src');
      await expect(shown).not.toHaveAttribute('src', other!);

      await wordmark.click();
      await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
      await page.setViewportSize({width: 999, height: 900});
      await expect(wordmark).toBeHidden();
    });
  }

  test('the login page shows the wordmark 35px high at the page edge, a link to Home', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/login');
    const wordmark = page.getByRole('link', {name: 'Wisp home'});
    await expect(wordmark).toHaveAttribute('href', '/');
    const mark = await boxOf(wordmark.locator('img').filter({visible: true}));
    expect({x: mark.x, height: mark.height}).toEqual({x: 20, height: 35});
  });
});
