import {BANK_TRANSACTION_CATEGORIES, type BankTransactionBreakdown} from '@wisp/contracts';

import {AI_ALLOWANCE, createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';

// A fractional display scale, where a browser may round what it holds still to a different pixel as content scrolls.
test.use({storageState: {cookies: [], origins: []}, deviceScaleFactor: 1.25});

const part = (key: string, amount: string, count: number) => ({key, label: key, amount, count});

test('Categories lists every category under its group with the transactions the breakdown counts in it', async ({
  page,
}) => {
  await mockJson(page, '**/accounts/me', createAccount());
  await mockJson(page, '**/accounts/me/ai-allowance', AI_ALLOWANCE);
  const requests: URLSearchParams[] = [];
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: 'year',
      by: 'allCategories',
      periods: [
        {
          start: '2025-01-01',
          end: '2025-12-31',
          complete: true,
          total: '28800.00',
          parts: [
            part('INCOME', '30000.00', 12),
            part('SHOPPING', '0.00', 2),
            part('GROCERIES', '-1200.00', 41),
          ],
        },
        {
          start: '2026-01-01',
          end: params.get('to')!,
          complete: false,
          total: '2080.00',
          parts: [
            part('INCOME', '2500.00', 1),
            part('UNCATEGORIZED', '-20.00', 1),
            part('GROCERIES', '-400.00', 1240),
          ],
        },
      ],
    } satisfies BankTransactionBreakdown);
  });

  await page.goto('/settings/categories');
  const list = page.getByRole('region', {name: 'Transactions per category'});
  const count = (label: string) => list.getByRole('listitem').filter({hasText: label});

  await expect(count('Groceries')).toHaveText(/1,281$/);
  // Income counts as any other category, and a category whose amounts cancel out still counts its rows.
  await expect(count('Income')).toHaveText(/13$/);
  await expect(count('Shopping')).toHaveText(/2$/);
  await expect(count('Education')).toHaveText(/0$/);
  await expect(list.getByRole('listitem').last()).toHaveText(/^Uncategorized\s*1$/);
  await expect(list.getByRole('listitem')).toHaveCount(BANK_TRANSACTION_CATEGORIES.length);
  await expect(list.getByRole('list')).toHaveCount(4);
  const group = (name: string) => list.getByRole('list', {name, exact: true}).getByRole('listitem');
  await expect(group('Categories').first()).toHaveText(/^Housing and utilities/);
  await expect(group('Categories').last()).toHaveText(/^Cash withdrawal/);
  await expect(group('Money in')).toHaveText([/^Income/, /^Refund/]);
  await expect(group('Transfers')).toHaveText([/^Transfer in/, /^Transfer out/]);
  await expect(group('Other')).toHaveText([/^Uncategorized/]);
  expect(
    await list
      .getByRole('list')
      .evaluateAll((lists) => lists.map((el) => el.getAttribute('aria-label'))),
  ).toEqual(['Categories', 'Money in', 'Transfers', 'Other']);
  await expect(list.getByText('Money in', {exact: true})).toBeVisible();
  // As the list scrolls, the title, the AI switch and the list's heading don't move by a single pixel.
  const heading = page.getByRole('heading', {name: 'Transactions per category'});
  const title = page.getByTestId('settings-dialog').locator('header h2');
  const [from, to] = await Promise.all([boxOf(title), boxOf(heading)]);
  const still = () =>
    page.screenshot({
      clip: {x: to.x, y: from.y, width: 400, height: to.y + to.height - from.y},
    });
  const before = await still();
  const scroller = page
    .locator('[data-radix-scroll-area-viewport]')
    .filter({has: page.getByRole('list', {name: 'Money in'})})
    .last();
  for (const top of [1, 7.4, 33.3, 150.6]) {
    await scroller.evaluate((element, y) => (element.scrollTop = y), top);
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect((await still()).equals(before), `pixels after scrolling ${top}px`).toBe(true);
  }

  const [params] = requests;
  expect(Object.fromEntries(params)).toMatchObject({interval: 'year', by: 'allCategories'});
  expect(params.get('to')).toBe(params.get('asOf'));
  expect(Number(params.get('to')!.slice(0, 4)) - Number(params.get('from')!.slice(0, 4))).toBe(19);
});
