import type {
  BankTransactionBreakdown,
  BankTransactionCashFlow,
  BankTransactionReviewCounts,
} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {API_URL, expect, test} from '../../fixtures';

test.use({storageState: VERIFIED_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

test('a real category total in a month reconciles with its transaction drill', async ({page}) => {
  await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  const response = await page.request.get(
    `${API_URL}/bank-transactions/breakdown?interval=month&by=category&from=2026-08-01&to=2026-08-31&asOf=2026-10-01`,
  );
  expect(response.ok()).toBe(true);
  const breakdown = (await response.json()) as BankTransactionBreakdown;
  const part = breakdown.periods[0]?.parts.find((item) => item.key === 'UNCATEGORIZED');
  if (!part) throw new Error('Missing seeded uncategorized spending');
  const spendingCents = Math.round(Number(part.amount) * 100);
  expect(spendingCents).toBeGreaterThan(0);
  const counts = (await (
    await page.request.get(`${API_URL}/bank-transactions/review-counts`)
  ).json()) as BankTransactionReviewCounts;

  await page.goto('/insights?period=2026-08');
  const row = page
    .getByRole('region', {name: 'By category'})
    .getByRole('listitem')
    .filter({hasText: 'Uncategorized'})
    .getByRole('link');
  await expect(row).toContainText(
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: breakdown.baseCurrency!,
      maximumFractionDigits: 0,
    }).format(Number(part.amount)),
  );
  await row.click();
  await page.getByRole('link', {name: 'Open in Transactions'}).click();
  await expect(page).toHaveURL(/\/transactions/);
  const search = new URL(page.url()).searchParams;
  expect(JSON.parse(search.get('categories')!)).toEqual(['UNCATEGORIZED']);
  // The link applies exactly the filters behind the total, so its list holds exactly the counted rows.
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['SPENDING']);
  expect(search.get('baseAmount')).toBe(counts.missingBaseAmount > 0 ? 'PRESENT' : null);
  const params = new URLSearchParams({
    'filter[date][from]': '2026-08-01',
    'filter[date][to]': '2026-08-31',
    'filter[categories][]': 'UNCATEGORIZED',
    'filter[cashFlows][]': 'SPENDING',
    'filter[baseAmount]': 'PRESENT',
    'pagination[pageSize]': '100',
  });
  const listResponse = await page.request.get(`${API_URL}/bank-transactions?${params}`);
  expect(listResponse.ok()).toBe(true);
  const list = (await listResponse.json()) as {
    total: number;
    transactions: {amountInBaseCurrency: string | null}[];
  };
  expect(
    list.transactions.reduce(
      (sum, item) => sum - Math.round(Number(item.amountInBaseCurrency) * 100),
      0,
    ),
  ).toBe(spendingCents);
  await expect(
    page.getByTestId('bank-transactions-summary-strip').getByRole('definition').first(),
  ).toHaveText(
    `${list.total.toLocaleString('en')} ${list.total === 1 ? 'transaction' : 'transactions'}`,
  );
});

test('a real income source reconciles with its drill from its month', async ({page}) => {
  await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  const response = await page.request.get(
    `${API_URL}/bank-transactions/breakdown?interval=month&by=source&from=2026-08-01&to=2026-08-31&asOf=2026-10-01`,
  );
  expect(response.ok()).toBe(true);
  const breakdown = (await response.json()) as BankTransactionBreakdown;
  const part = breakdown.periods[0]?.parts[0];
  if (!part) throw new Error('Missing seeded income');

  // The money flow is drawn for whole months only, and the seeded data stops on 26 August.
  await page.route('**/bank-transactions/cash-flow?**', async (route) => {
    const answer = await route.fetch();
    const flow = (await answer.json()) as BankTransactionCashFlow;
    const periods = flow.periods.map((period) => ({...period, covered: 'whole' as const}));
    await route.fulfill({response: answer, json: {...flow, periods}});
  });
  await page.goto('/insights?tab=cash&period=2026-08');
  const source = page
    .getByRole('region', {name: /^Where your money went/})
    .getByRole('link', {name: new RegExp(part.label)});
  await expect(source).toContainText(
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: breakdown.baseCurrency!,
      maximumFractionDigits: 0,
    }).format(Number(part.amount)),
  );
  await source.click();
  await expect(page).toHaveURL(/\/transactions/);
  const search = new URL(page.url()).searchParams;
  expect(part.merchantGroupId).toBeTruthy();
  expect(search.get('merchantGroup')).toBe(part.merchantGroupId);
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['INCOME']);
  await expect(page.getByRole('button', {name: 'Remove filter: Employer'})).toBeVisible();
  const params = new URLSearchParams({
    'filter[date][from]': '2026-08-01',
    'filter[date][to]': '2026-08-31',
    'filter[cashFlows][]': 'INCOME',
    'filter[baseAmount]': 'PRESENT',
    'filter[merchantGroup]': part.merchantGroupId!,
    'pagination[pageSize]': '100',
  });
  const list = (await (
    await page.request.get(`${API_URL}/bank-transactions?${params}`)
  ).json()) as {total: number; transactions: {amountInBaseCurrency: string | null}[]};
  expect(
    list.transactions.reduce(
      (sum, item) => sum + Math.round(Number(item.amountInBaseCurrency) * 100),
      0,
    ),
  ).toBe(Math.round(Number(part.amount) * 100));
  await expect(
    page.getByTestId('bank-transactions-summary-strip').getByRole('definition').first(),
  ).toHaveText(
    `${list.total.toLocaleString('en')} ${list.total === 1 ? 'transaction' : 'transactions'}`,
  );
});
