import type {BankTransactionCategoryUpdate, TestBankTransactionInput} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {runClock} from '../../utils/clock';
import {boxOf, layoutShifts} from '../../utils/layout';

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
      const count = link.getByText(text, {exact: true});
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
    await expect(refreshed.getByText('2', {exact: true})).toBeVisible();
    expect(reads).toBe(2);
  });

  test('refreshes right after a review on the Transactions page', async ({page, bankData}) => {
    const {bankAccounts} = await bankData({accounts: [{transactions: uncategorizedRows(3)}]});
    const [transactionId] = bankAccounts[0].transactionIds;

    await page.goto(`/transactions?transactionId=${transactionId}`);
    const nav = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(nav.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await page.getByRole('combobox', {name: 'Transaction category'}).click();
    await page.getByRole('option', {name: 'Travel', exact: true}).click();
    await expect(page.getByRole('combobox', {name: 'Transaction category'})).toHaveText('Travel');
    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', {name: 'Transactions, 2 uncategorized'})).toBeVisible();
  });
});

test.describe('the Wisp mark', () => {
  test('the sidebar shows the logo lockup in a 36px home link, and the symbol alone in the same place when collapsed, where it expands the sidebar', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/insights');
    const link = page.getByRole('link', {name: 'Wisp home'});
    const [target, symbol, wordmark] = await Promise.all([
      boxOf(link),
      boxOf(link.getByTestId('wisp-symbol')),
      boxOf(link.getByTestId('wisp-wordmark')),
    ]);
    expect(target.height).toBe(36);
    expect(symbol).toMatchObject({width: 24, height: 24});
    const unit = symbol.width / 918.74;
    expect(Math.abs(wordmark.x - (symbol.x + symbol.width) - 290.66 * unit)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(wordmark.width - 1915 * unit)).toBeLessThanOrEqual(0.5);
    expect({y: wordmark.y, height: wordmark.height}).toEqual({y: symbol.y, height: symbol.height});

    await page.getByRole('button', {name: 'Collapse sidebar'}).click();
    const expand = page.getByRole('button', {name: 'Expand sidebar'});
    await expect.poll(async () => await boxOf(expand)).toMatchObject({width: 36, height: 36});
    expect(layoutShifts(symbol, await boxOf(expand.getByTestId('wisp-symbol')))).toEqual([]);

    await expand.click();
    await link.click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
  });

  test('auth pages show the mark at 48px', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/login');
    const mark = await boxOf(
      page.getByRole('link', {name: 'Wisp home'}).getByTestId('wisp-symbol'),
    );
    expect(mark.width).toBe(48);
    expect(mark.height).toBe(48);
  });
});
