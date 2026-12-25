import type {BankTransactionsResponse} from '@wisp/contracts';

import {shopRow} from '../../data/test-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {recordAnnouncements} from '../../utils/accessibility';
import {holdRequests} from '../../utils/api-mocks';
import {boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {noteFromAnotherDevice} from '../../utils/notes';
import {recordQueries} from '../../utils/requests';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '-12.40', day: '2026-10-02'},
  {name: 'Example Hardware', amount: '-48.00', day: '2026-10-05', note: 'Shelves for the hallway'},
  {name: 'Example Florist', amount: '-48.10', day: '2026-10-06'},
  {name: 'Example Employer', amount: '2400.00', day: '2026-10-25'},
];

const searchParam = (page: {url: () => string}) => new URL(page.url()).searchParams;

test('searches with a long description and restores it from the URL', async ({
  page,
  freshAccount: _account,
}) => {
  const description = '€'.repeat(1000);
  const searches = recordQueries(page, /\/bank-transactions$/);
  const {search, noMatches} = transactionList(page);
  await page.goto('/transactions?search=initial&pageIndex=2');
  await search.fill(description);
  await expect.poll(() => searches.last()?.get('filter[search]')).toBe(description);
  await expect(noMatches).toContainText('Try a merchant, note or exact amount.');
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
  await page.getByRole('button', {name: 'Clear search and filters'}).click();
  expect(((await (await unfiltered).json()) as BankTransactionsResponse).total).toBe(0);
  await expect(
    page.getByRole('main').getByRole('heading', {name: 'No transactions yet'}),
  ).toBeVisible();
  await expect(transactionList(page).title).toBeFocused();
  expect(searchParam(page).has('search')).toBe(false);
});

test('emptying the search box, or Escape in it, takes the search out of the address and keeps the other filters', async ({
  page,
  freshAccount: _account,
}) => {
  const {search} = transactionList(page);
  await page.goto('/transactions?uncategorized=true&search=bakery');
  await expect(search).toHaveValue('bakery');
  await search.fill('');
  await expect(search).toBeFocused();
  await expect.poll(() => searchParam(page).has('search')).toBe(false);
  await search.fill('bakery');
  await expect.poll(() => searchParam(page).get('search')).toBe('bakery');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect.poll(() => searchParam(page).has('search')).toBe(false);
  expect(searchParam(page).get('uncategorized')).toBe('true');
});

test('an address with an unknown settings section opens no Settings and names its page, and search filters the list', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          shopRow(0, '2026-10-12', {description: 'Example Shop'}),
          shopRow(1, '2026-09-03', {description: 'Example Bakery'}),
        ],
      },
    ],
  });
  const {search, rows} = transactionList(page);
  await page.goto('/transactions?settings=unknown');
  await expect(rows).toHaveCount(2);
  await expect(page).toHaveTitle('Transactions · Wisp');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('link', {name: 'Settings'})).not.toHaveAttribute('aria-current');
  await search.fill('bakery');
  await expect(rows).toHaveCount(1);
  await expect.poll(() => searchParam(page).get('search')).toBe('bakery');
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

  await expect(list.noMatches).toContainText('Try a merchant, note or exact amount.');
  await page.getByRole('button', {name: 'Search all dates'}).click();

  await expect(page).not.toHaveURL(/[?&]date=/);
  expect(searchParam(page).get('search')).toBe('bakery');
  await expect(list.noMatches).toBeVisible();
  await expect(page.getByRole('button', {name: 'Search all dates'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Clear search and filters'})).toBeVisible();
  const [searchLine, note] = await Promise.all([boxOf(list.toolbar), boxOf(list.noMatches)]);
  expect(note.y).toBeGreaterThanOrEqual(searchLine.y + searchLine.height);
});

for (const viewport of [
  {width: 390, height: 844},
  {width: 1280, height: 900},
]) {
  test(`at ${viewport.width}px, search finds a transaction by its name, its note or its exact amount, says what each search found as it is now, and keeps the search in the address`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactions: PAYMENTS.map(({name, amount, day, note}) => ({
            description: name,
            amount,
            bookingDate: day,
            note,
          })),
        },
      ],
    });
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    const {search, rows, filters} = transactionList(page);
    const said = page.getByRole('status').filter({hasText: /^(No matches|\d+ transactions?)$/});
    const expectListed = (names: string[]) =>
      expect(rows).toHaveText(names.map((name) => new RegExp(name)));

    await expect(rows).toHaveCount(PAYMENTS.length);
    await expect(said).toHaveCount(0);
    await search.fill('bakery');
    await expectListed(['Example Bakery']);
    await expect(said).toHaveText('1 transaction');
    await expect(page).toHaveURL(/[?&]search=bakery/);
    const announced = await recordAnnouncements(said);

    await search.fill('hallway');
    await expectListed(['Example Hardware']);
    await expect.poll(announced).toEqual(['1 transaction']);

    await search.fill('48,00');
    await expectListed(['Example Hardware']);
    await expect.poll(announced).toEqual(['1 transaction', '1 transaction']);

    await noteFromAnotherDevice(page, bankAccounts[0].transactionIds[0], 'Cake for the hallway');
    await search.fill('hallway');
    await expectListed(['Example Hardware', 'Example Bakery']);
    const refetched = page.waitForResponse(/\/bank-transactions\?/);
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await (await refetched).finished();
    await search.fill('€2400');
    await expectListed(['Example Employer']);
    await expect
      .poll(announced)
      .toEqual(['1 transaction', '1 transaction', '2 transactions', '1 transaction']);

    await page.reload();
    await expect(search).toHaveValue('€2400');
    await expectListed(['Example Employer']);

    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(page).not.toHaveURL(/[?&]search=/);
    await expectListed([...PAYMENTS].reverse().map(({name}) => name));

    await search.fill('pharmacy');
    await expect(said).toHaveText('No matches');
    await page.getByRole('button', {name: 'Clear search and filters'}).click();
    await expect(said).toHaveText('4 transactions');
    await expect(filters).toBeFocused();
  });
}

test('while new rows load, the old ones stay dimmed, and clearing a filter without matches never calls the list empty', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {amount: '100.00', bookingDate: '2026-08-19', description: 'Salary'},
          {amount: '-12.50', bookingDate: '2026-08-17', description: 'Provider purchase'},
        ],
      },
    ],
  });
  await page.goto('/transactions?search=Salary');
  const {rows, search, clearSearchAndFilters} = transactionList(page);
  await expect(rows).toHaveCount(1);
  const main = page.getByRole('main');
  const refresh = main.locator('[aria-busy=true]');
  const noMatches = page.getByRole('heading', {name: 'No matches'});
  let release = await holdRequests(page, /\/bank-transactions\?/);
  try {
    await search.fill('No such shop');
    await expect(refresh).toHaveCSS('opacity', '0.5');
    await expect(rows).toHaveCount(1);
  } finally {
    release();
  }
  await expect(noMatches).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, {seen});
    new MutationObserver(() => {
      if (document.body.textContent.includes('No transactions yet')) seen.push('empty');
    }).observe(document.body, {childList: true, subtree: true, characterData: true});
  });
  release = await holdRequests(page, /\/bank-transactions\?/);
  try {
    await clearSearchAndFilters.click();
    await expect(main.getByText('Loading transactions')).toBeAttached();
    await expect(noMatches).toHaveCount(0);
  } finally {
    release();
  }
  await expect(rows).toHaveCount(2);
  expect(await page.evaluate(() => (window as unknown as {seen: string[]}).seen)).toEqual([]);
});
