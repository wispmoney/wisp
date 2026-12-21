import type {BankTransactionsResponse} from '@wisp/contracts';

import {shopRow} from '../../data/test-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';

const searchParam = (page: {url: () => string}) => new URL(page.url()).searchParams;

test('searches with a long description and restores it from the URL', async ({
  page,
  freshAccount: _account,
}) => {
  const description = '€'.repeat(1000);
  const searches = recordQueries(page, /\/bank-transactions$/);
  const {search} = transactionList(page);
  await page.goto('/transactions?search=initial&pageIndex=2');
  await search.fill(description);
  await expect.poll(() => searches.last()?.get('filter[search]')).toBe(description);
  await expect(page.getByText(`Nothing matches "${description.slice(0, 40)}…".`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  expect(searchParam(page).get('search')).toBe(description);
  expect(searchParam(page).has('pageIndex')).toBe(false);

  await page.reload();
  await expect(search).toHaveValue(description);
  await search.fill(`${description}y`);
  await expect(search).toHaveValue(description);
  await expect(transactionList(page).title).toBeVisible();
  const unfiltered = page.waitForResponse(
    (response) =>
      /\/bank-transactions\?/.test(response.url()) &&
      !new URL(response.url()).searchParams.has('filter[search]'),
  );
  await page.getByRole('button', {name: 'Clear filters'}).first().click();
  expect(((await (await unfiltered).json()) as BankTransactionsResponse).total).toBe(0);
  await expect(
    page.getByRole('main').getByRole('heading', {name: 'No transactions yet'}),
  ).toBeVisible();
  expect(searchParam(page).has('search')).toBe(false);

  await page.goto('/transactions?uncategorized=true&search=bakery');
  const clear = page.getByRole('button', {name: 'Clear search'});
  await clear.click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  await expect.poll(() => searchParam(page).has('search')).toBe(false);
  await search.fill('bakery');
  await expect.poll(() => searchParam(page).get('search')).toBe('bakery');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect.poll(() => searchParam(page).has('search')).toBe(false);
});

test('a search within dates that matches nothing widens to all dates', async ({page, bankData}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          shopRow(0, '2026-10-12', {description: 'Example Shop'}),
          shopRow(1, '2026-09-03', {description: 'Example Bookshop'}),
        ],
      },
    ],
  });
  const list = transactionList(page);
  const october = encodeURIComponent(JSON.stringify({from: '2026-10-01', to: '2026-10-31'}));
  await page.goto(`/transactions?search=bakery&date=${october}`);

  await expect(page.getByRole('heading', {name: 'No matching transactions'})).toBeVisible();
  await expect(page.getByText('Nothing matches "bakery" with these filters.')).toBeVisible();
  await page.getByRole('button', {name: 'Search all dates'}).click();

  await expect(page).not.toHaveURL(/[?&]date=/);
  expect(searchParam(page).get('search')).toBe('bakery');
  await expect(page.getByText('Nothing matches "bakery".')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Search all dates'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Clear filters'})).toBeVisible();
  const [titleRow, card] = await Promise.all([boxOf(list.header), boxOf(list.noMatches)]);
  expect(card.y - (titleRow.y + titleRow.height)).toBeCloseTo(16, 1);
});
