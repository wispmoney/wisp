import {BANK_TRANSACTION_CATEGORIES, type BankTransactionBreakdown} from '@wisp/contracts';

import {AI_ALLOWANCE, createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';

test.use({storageState: {cookies: [], origins: []}});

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
  // Scrolled to the end, the AI switch and the list's heading stay under the dialog's header.
  const header = page.getByTestId('settings-dialog').locator('header');
  const aiRow = page.getByTestId('ai-categorization-row');
  await list.getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect
    .poll(async () => {
      const headerBox = (await header.boundingBox())!;
      return Math.round((await aiRow.boundingBox())!.y - (headerBox.y + headerBox.height));
    })
    .toBe(0);
  await expect(page.getByRole('heading', {name: 'Transactions per category'})).toBeInViewport();

  const [params] = requests;
  expect(Object.fromEntries(params)).toMatchObject({interval: 'year', by: 'allCategories'});
  expect(params.get('to')).toBe(params.get('asOf'));
  expect(Number(params.get('to')!.slice(0, 4)) - Number(params.get('from')!.slice(0, 4))).toBe(19);
});
