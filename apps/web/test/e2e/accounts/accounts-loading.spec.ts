import type {Locator} from '@playwright/test';
import type {TestBankAccountInput} from '@wisp/contracts';
import {format, subMonths} from 'date-fns';

import {API_URL, accountsPage, expect, test} from '../../fixtures';
import {holdRequests, mockBankRefresh, routeBankConnectionsApi} from '../../utils/api-mocks';
import {boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {exampleNlIban} from '../../utils/statement-files';

const BANK = 'Example Bank';
const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  iban: exampleNlIban(1234),
};

test.use({serviceWorkers: 'block'});

for (const {width, text, overflowChecks, label} of [
  {width: 1280, text: 1, overflowChecks: ['200%'], label: ''},
  {width: 390, text: 1, overflowChecks: [], label: ''},
  {width: 340, text: 1, overflowChecks: [], label: ''},
  {width: 320, text: 1.5, overflowChecks: ['200%'], label: ' with large text'},
]) {
  test(`while the list and then the balance line load at ${width}px${label}, the total balance shows as loading and their placeholders are as wide and tall as what replaces them`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockBankRefresh(page);
    const monthly = (balance: string): TestBankAccountInput => ({
      ...checking,
      balance,
      transactionsFetchedThrough: format(new Date(), 'yyyy-MM-dd'),
      transactions: [1, 2, 3, 4, 5, 6].map((months) => ({
        amount: '40.00',
        bookingDate: format(subMonths(new Date(), months), 'yyyy-MM-dd'),
      })),
    });
    await bankData({
      bankName: BANK,
      accounts: [monthly('1440.00'), {...monthly('2440.00'), name: 'Example Savings'}],
    });
    const gate = () => {
      let open = () => {};
      const opened = new Promise<void>((resolve) => (open = resolve));
      return {open, opened};
    };
    const connections = gate();
    let listAnswered = false;
    let trendBeforeList = false;
    await routeBankConnectionsApi(page, async (route) => {
      await connections.opened;
      listAnswered = true;
      await route.fallback();
    });
    page.on('request', (request) => {
      if (request.url().startsWith(`${API_URL}/bank-transactions/balance-trend?`))
        trendBeforeList ||= !listAnswered;
    });
    const releaseTrend = await holdRequests(page, `${API_URL}/bank-transactions/balance-trend?**`);
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const fitsLarger = async () => {
      for (const size of overflowChecks) {
        const larger = await page.addStyleTag({content: `html { font-size: ${size}; }`});
        await expectNoHorizontalOverflow(page);
        await larger.evaluate((style) => (style as Element).remove());
      }
    };
    try {
      await page.addStyleTag({content: `html { font-size: ${text * 100}%; }`});
      const placeholder = accounts.loading;
      await expect(placeholder).toBeVisible();
      await expect(accounts.total).toHaveAttribute('aria-busy', 'true');
      await expectNoHorizontalOverflow(page);
      await fitsLarger();
      const [first, second, placeholderRow] = await Promise.all([
        boxOf(accounts.total),
        boxOf(placeholder),
        boxOf(placeholder.locator('[data-bone-row]').first()),
      ]);
      expect({x: second.x, width: second.width}).toEqual({x: first.x, width: first.width});
      const amountEnd = async (row: Locator) => {
        const box = await boxOf(row.locator('.figure').last());
        return box.x + box.width;
      };
      const placeholderAmountEnd = await amountEnd(placeholder.locator('[data-bone-row]').first());

      connections.open();
      const group = accounts.bank(BANK);
      await expect(group).toBeVisible();
      const firstRow = group.getByRole('listitem').first();
      expect(await amountEnd(firstRow)).toBe(placeholderAmountEnd);
      expect(await boxOf(accounts.total)).toEqual(first);
      expect(await boxOf(group)).toEqual(second);
      expect(await boxOf(firstRow)).toEqual(placeholderRow);
      await expect(accounts.total.getByTestId('chart-room')).toBeVisible();
      await expect(accounts.total).toHaveAttribute('aria-busy', 'true');

      releaseTrend();
      await expect(accounts.balanceNote(accounts.total)).toBeVisible();
      expect(trendBeforeList).toBe(false);
      await expect(accounts.balanceLine(accounts.total)).toBeVisible();
      await expect(accounts.total).not.toHaveAttribute('aria-busy');
      expect(await boxOf(accounts.total)).toEqual(first);
      expect(await boxOf(group)).toEqual(second);
      expect(await boxOf(firstRow)).toEqual(placeholderRow);
      await expect(accounts.totalFigure).toHaveText('€3,880.00');
      await fitsLarger();
    } finally {
      connections.open();
      releaseTrend();
    }
  });
}
