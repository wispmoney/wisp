import {type Page, expect} from '@playwright/test';
import type {BankTransactionTotals} from '@wisp/contracts';

import {API_URL} from '../fixtures';
import {aiReply, fulfillJson} from './api-mocks';

export const needRows = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region', {name: 'Needs you', exact: true})
    .getByRole('listitem');

export const importedLine = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('paragraph')
    .filter({hasText: /^\d+ transactions?($|,| from)/});

export const REVIEW_COUNTS = `${API_URL}/bank-transactions/review-counts`;
export const isSortedRows = (url: URL) =>
  url.pathname === '/bank-transactions/totals' &&
  url.searchParams.getAll('filter[categorySources][]').includes('AI');

export async function sortedRows(
  page: Page,
  {placed, unplaced = 0}: {placed: number; unplaced?: number},
) {
  const asked: string[] = [];
  await aiReply(page, isSortedRows, async (route) => {
    asked.push(route.request().url());
    const asksUnplaced = new URL(route.request().url()).searchParams
      .getAll('filter[categories][]')
      .includes('UNCATEGORIZED');
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    const totals = (await response.json()) as BankTransactionTotals;
    await fulfillJson<BankTransactionTotals>(
      route,
      {...totals, count: asksUnplaced ? unplaced : placed + unplaced},
      response,
    );
  });
  return asked;
}
