import type {Page} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockBankConnections, mockJson} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {addNote, importStatement, importedTransactions} from '../../utils/statement';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '-12.40', day: '2026-10-02'},
  {name: 'Example Hardware', amount: '-48.00', day: '2026-10-05'},
  {name: 'Example Florist', amount: '-48.10', day: '2026-10-06'},
  {name: 'Example Employer', amount: '2400.00', day: '2026-10-25'},
];

const expectListed = (page: Page, names: string[]) =>
  expect(page.getByTestId('bank-transaction-ledger').getByRole('listitem')).toHaveText(
    names.map((name) => new RegExp(name)),
  );

for (const viewport of [
  {width: 390, height: 844},
  {width: 1280, height: 900},
]) {
  test(`at ${viewport.width}px, search finds a transaction by its name, its note or its exact amount, and keeps the search in the address`, async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatement(page, PAYMENTS);
    const hardware = (await importedTransactions(page)).find(
      ({description}) => description === 'Example Hardware',
    );
    await addNote(page, hardware!.id, 'Shelves for the hallway');
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    const search = page.getByRole('searchbox', {name: 'Search transactions'});

    await search.fill('bakery');
    await expectListed(page, ['Example Bakery']);
    await expect(page).toHaveURL(/[?&]search=bakery/);

    await search.fill('hallway');
    await expectListed(page, ['Example Hardware']);

    await search.fill('48,00');
    await expectListed(page, ['Example Hardware']);
    await search.fill('€2400');
    await expectListed(page, ['Example Employer']);

    await page.reload();
    await expect(search).toHaveValue('€2400');
    await expectListed(page, ['Example Employer']);

    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(page).not.toHaveURL(/[?&]search=/);
    await expectListed(
      page,
      [...PAYMENTS].reverse().map(({name}) => name),
    );
  });
}

test.describe('with a mocked list', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('a long search that matches nothing says so, and Clear search and filters brings every row back', async ({
    page,
  }) => {
    const description = '€'.repeat(1000);
    const searches: Array<string | null> = [];
    await mockJson(
      page,
      '**/accounts/me',
      createAccount({
        id: '00000000-0000-4000-8000-000000000200',
        name: 'Alex Example',
        email: 'user@example.com',
      }),
    );
    await mockBankConnections(page, []);
    await page.route('**/bank-transactions?**', (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
      const search = new URL(route.request().url()).searchParams.get('filter[search]');
      searches.push(search);
      return fulfillJson(route, {transactions: [], total: 0});
    });
    await page.route('**/bank-transactions/totals?**', (route) =>
      fulfillJson(route, {
        count: 0,
        spending: '0.00',
        income: '0.00',
        net: '0.00',
        baseCurrency: 'EUR',
        excluded: {missingBaseAmount: 0},
      }),
    );
    await page.goto('/transactions?search=initial&pageIndex=2');
    const search = page.getByRole('searchbox', {name: 'Search transactions'});
    await search.fill(description);
    await expect.poll(() => searches[searches.length - 1]).toBe(description);
    await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
    await expect(page.getByText('Try a merchant, note or exact amount.')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(new URL(page.url()).searchParams.get('search')).toBe(description);
    expect(new URL(page.url()).searchParams.has('pageIndex')).toBe(false);

    await page.reload();
    await expect(search).toHaveValue(description);
    await search.fill(`${description}y`);
    await expect(search).toHaveValue(description);
    await page.getByRole('button', {name: 'Clear search and filters'}).click();
    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    expect(new URL(page.url()).searchParams.has('search')).toBe(false);
  });

  test('a search within dates that matches nothing widens to all dates', async ({page}) => {
    await mockJson(
      page,
      '**/accounts/me',
      createAccount({
        id: '00000000-0000-4000-8000-000000000202',
        name: 'Alex Example',
        email: 'user@example.com',
      }),
    );
    await page.route('**/bank-transactions?**', (route) =>
      ['fetch', 'xhr'].includes(route.request().resourceType())
        ? fulfillJson(route, {transactions: [], total: 0})
        : route.continue(),
    );
    const october = encodeURIComponent(JSON.stringify({from: '2026-10-01', to: '2026-10-31'}));
    await page.goto(`/transactions?search=bakery&date=${october}`);

    await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
    await page.getByRole('button', {name: 'Search all dates'}).click();

    await expect(page).not.toHaveURL(/[?&]date=/);
    expect(new URL(page.url()).searchParams.get('search')).toBe('bakery');
    await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Search all dates'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Clear search and filters'})).toBeVisible();
  });
});
