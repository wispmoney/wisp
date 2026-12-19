import type {Page} from '@playwright/test';
import type {
  BankTransaction,
  BankTransactionCategoryImpact,
  TestBankDataResponse,
} from '@wisp/contracts';

import {
  HISTORY_TOTALS,
  SHOPPING_TOTALS,
  TODAY,
  history,
  shopRow,
} from '../../data/test-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  categorizeWalk,
  expect,
  filterPanel,
  selectionDock,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  pageScroller,
  visibleText,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {
  filterChip,
  showUncategorized,
  transactionsUncategorized,
  uncategorizedChip,
} from '../../utils/transaction-filters';

const SAVINGS_IBAN = 'NL91ABNA0417164300';

test.use({timezoneId: 'Europe/Amsterdam'});

function recordWrites(page: Page) {
  const writes: Array<{id: string; body: unknown}> = [];
  page.on('request', (request) => {
    const match = new URL(request.url()).pathname.match(
      /\/bank-transactions\/([\da-f-]{36}|bulk-category)(\/category)?$/,
    );
    if (request.method() === 'PATCH' && match && (match[2] || match[1] === 'bulk-category'))
      writes.push({id: match[1], body: request.postDataJSON()});
  });
  return writes;
}

const categoryStatus = (page: Page) =>
  transactionDetails(page)
    .root.getByRole('definition')
    .filter({has: page.getByRole('combobox', {name: 'Transaction category'})})
    .getByRole('status');

async function offerFollowUp(page: Page, correctedId: string, otherIds: string[]) {
  const others = await Promise.all(
    otherIds.map(async (id) => {
      const response = await page.request.get(`${API_URL}/bank-transactions/${id}`, {
        headers: APP_ORIGIN_HEADERS,
      });
      const row = (await response.json()) as BankTransaction;
      return {
        id: row.id,
        transactionDate: row.transactionDate,
        bookingDate: row.bookingDate,
        displayDescription: row.displayDescription,
        amount: row.amount,
        currency: row.currency,
        category: row.category,
        categoryStatus: row.categoryStatus,
        categorySource: row.categorySource,
      };
    }),
  );
  await page.route(new RegExp(`/bank-transactions/${correctedId}/category-impact\\?`), (route) => {
    const category = new URL(route.request().url()).searchParams.get(
      'category',
    ) as BankTransactionCategoryImpact['category'];
    return fulfillJson(route, {
      action: 'APPLY',
      category,
      total: others.length,
      transactions: others,
    } satisfies BankTransactionCategoryImpact);
  });
  await page.route(new RegExp(`/bank-transactions/${correctedId}/category$`), async (route) => {
    const {category, applyToTransactionIds = []} = route.request().postDataJSON() as {
      category: string;
      applyToTransactionIds?: string[];
    };
    for (const id of applyToTransactionIds)
      await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
        data: {category},
        headers: APP_ORIGIN_HEADERS,
      });
    await route.fallback();
  });
}

const idsOf = (data: TestBankDataResponse) => data.bankAccounts[0].transactionIds;

async function openList(page: Page, path = '/transactions') {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(path);
}

test('opens a row in the rail beside the list, lists the uncategorized rows from the count by the title and settles them by picking a category, and keeps chips in the address', async ({
  page,
  bankData,
}) => {
  test.slow();
  const rows = history();
  rows[4] = {...rows[4], description: rows[1].description};
  const ids = idsOf(await bankData({accounts: [{transactions: rows}]}));
  const list = transactionList(page);
  const lists = recordQueries(page, /\/bank-transactions$/);
  const dayTotals = recordQueries(page, /\/bank-transactions\/day-totals$/);
  const writes = recordWrites(page);
  await offerFollowUp(page, ids[1], [ids[4]]);
  await openList(page);
  await expect(list.rows).toHaveCount(50);
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  const fullList = await boxOf(list.day('Today'));

  const opened = transactionRow(page, 'Example Shop 3').open;
  await opened.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${ids[2]}`));
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  const details = transactionDetails(page);
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await expect(opened).toHaveAttribute('aria-current', 'true');
  await expect
    .poll(async () => {
      const [day, railBox, pageRight] = await Promise.all([
        boxOf(list.day('Today')),
        boxOf(rail),
        page.evaluate(() => document.body.getBoundingClientRect().right),
      ]);
      return {
        beside: railBox.x >= day.x + day.width,
        narrowed: day.width < fullList.width,
        edges: [railBox.y, railBox.height, pageRight - railBox.x - railBox.width],
      };
    })
    .toEqual({beside: true, narrowed: true, edges: [8, 900 - 16, 8]});
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  await page.reload();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await transactionRow(page, 'Example Shop 4').open.click();
  await expect(details.heading('Example Shop 4')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(rail).toHaveCount(0);
  await expect.poll(async () => (await boxOf(list.day('Today'))).width).toBe(fullList.width);

  await expect(transactionsUncategorized(page, 3)).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await expect(list.header.getByRole('button')).toContainText(['3 uncategorized']);
  await page.goto('/transactions?needsAttention=true');
  await expect(page).toHaveURL(/[?&]uncategorized=true/);
  await expect(page).not.toHaveURL(/needsAttention/);
  await expect(list.rows).toHaveCount(3);
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
  await showUncategorized(page);
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveCount(0);
  await expect(list.rows).toHaveCount(3);
  expect(lists.last()?.get('filter[uncategorized]')).toBe('true');
  await expect(list.totals).toHaveCount(0);
  for (const row of [
    transactionRow(page, 'Example Shop 2').root.nth(0),
    transactionRow(page, 'Example Shop 2').root.nth(1),
    transactionRow(page, 'Example Shop 6').root,
  ])
    await expect(row.getByRole('paragraph').nth(1)).toHaveText('Uncategorized');

  await transactionRow(page, 'Example Shop 2').root.first().getByRole('button').click();
  const category = details.category;
  await expect(category).toHaveText('Choose a category');
  await expect(categoryStatus(page)).toHaveText('Uncategorized');
  await expect(page.getByRole('button', {name: /Looks right|Mark checked/})).toHaveCount(0);
  await category.click();
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('option', {name: 'Uncategorized'})).toHaveCount(0);
  await page.getByPlaceholder('Search categories…').fill('groc');
  await expect(page.getByRole('option')).toHaveText(['Groceries']);
  await page.getByRole('option', {name: 'Groceries', exact: true}).click();
  const step = rail.getByRole('region', {
    name: 'Move the other Example Shop 2 payment to Groceries too?',
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/bank-transactions\?/, async (route) => {
    if (writes.length > 0) await held;
    await route.fallback();
  });
  await step.getByRole('button', {name: 'Move both to Groceries', exact: true}).click();
  try {
    await expect.poll(() => writes.length).toBe(1);
    await expect(transactionRow(page, 'Example Shop 2').root).toHaveCount(1);
  } finally {
    release();
  }
  await expect(transactionRow(page, 'Example Shop 2').root).toHaveCount(0);
  await expect(step).toBeHidden();
  await expect(category).toHaveText('Groceries');
  expect(writes).toEqual([
    {id: ids[1], body: {category: 'GROCERIES', applyToTransactionIds: [ids[4]]}},
  ]);
  await expect(list.rows).toHaveCount(1);
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/transactionId/);

  await transactionRow(page, 'Example Shop 6').open.click();
  await expect(details.heading('Example Shop 6')).toBeVisible();
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
  await expect(list.rows).toHaveCount(50);
  await expect(details.heading('Example Shop 6')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(filterChip(page, 'Uncategorized')).toHaveCount(0);
  await expect(uncategorizedChip(page)).toHaveText('1 uncategorized');
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);

  const menu = await filterPanel(page).open('Categories');
  await expect(menu.getByRole('option', {name: 'Uncategorized'})).toHaveCount(0);
  await page.getByRole('option', {name: 'Shopping', exact: true}).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/categories=%5B%22SHOPPING%22%5D/);
  await expect.poll(() => visibleText(list.totals)).toBe(SHOPPING_TOTALS);
  expect(dayTotals.last()?.get('filter[categories][]')).toBe('SHOPPING');
  await page.reload();
  await expect(page.getByRole('button', {name: 'Remove filter: Shopping'})).toBeVisible();
  await page.getByRole('button', {name: 'Remove filter: Shopping'}).click();
  await expect(page).not.toHaveURL(/categories=/);
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
});

test('one Close leaves the rail and keeps a list changed beside it, after a link to a row or a link inside its details', async ({
  page,
  bankData,
}) => {
  test.slow();
  const rows = history();
  const [own, other] = [rows[2], {...rows[3], amount: '10.00'}];
  const ids = idsOf(
    await bankData({
      accounts: [
        {
          transactions: [
            ...rows.slice(0, 2),
            {...own, counterpartyIban: SAVINGS_IBAN},
            ...rows.slice(4),
          ],
        },
        {iban: SAVINGS_IBAN, transactions: [other]},
      ],
    }),
  );
  const list = transactionList(page);
  const details = transactionDetails(page);
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});

  await page.goto(`/transactions?transactionId=${ids[2]}`);
  await expect(details.heading('Example Shop 3')).toBeVisible();
  const totals = await (async () => {
    await expect(list.totalsFigures.first()).toBeVisible();
    return visibleText(list.totals);
  })();
  await transactionRow(page, 'Example Shop 1').open.click();
  await expect(details.heading('Example Shop 1')).toBeVisible();
  await page.reload();
  await expect(details.heading('Example Shop 1')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect.poll(() => visibleText(list.totals)).toBe(totals);

  await page.goto(`/transactions?transactionId=${ids[2]}`);
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await showUncategorized(page);
  await expect(list.rows).toHaveCount(3);
  await page.reload();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await page.setViewportSize({width: 1440, height: 300});
  const scroller = pageScroller(page);
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await details.close.click();
  await expect(rail).toBeHidden();
  await animationsSettled(list.rows.first());
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.setViewportSize({width: 1440, height: 900});
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(list.totals).toHaveCount(0);

  await filterChip(page, 'Uncategorized').click();
  await transactionRow(page, 'Example Shop 3').open.click();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await showUncategorized(page);
  await expect(list.rows).toHaveCount(3);
  await details.otherSide.click();
  await expect(details.heading('Example Shop 4')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
});

test('with every transaction categorized, the title shows no count and a link to the uncategorized rows says all categorized', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: history().map((row) =>
          row.category === 'NEEDS_REVIEW' || row.category === null
            ? {...row, category: 'GROCERIES', categoryStatus: 'COMPLETED', categorySource: 'AI'}
            : row,
        ),
      },
    ],
  });
  const list = transactionList(page);
  await openList(page);
  await expect(list.rows).toHaveCount(50);
  await expect(page.getByRole('link', {name: 'Transactions', exact: true}).first()).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveCount(0);
  await page.goto('/transactions?uncategorized=true');
  await expect(page.getByRole('heading', {name: 'All categorized'})).toBeVisible();
  await expect(list.categorize).toHaveCount(0);
  await expect(list.rows).toHaveCount(0);
});

test('a row that keeps its category says when its re-check failed; a row skipped with AI categorization off shows its source, or Uncategorized without a category', async ({
  page,
  bankData,
}) => {
  const rows = history();
  const kept = {category: 'GROCERIES', categoryStatus: 'FAILED', categorySource: 'AI'} as const;
  rows[2] = {...rows[2], ...kept};
  rows[3] = {...rows[3], ...kept, categoryStatus: 'SKIPPED'};
  rows[6] = {...rows[6], category: null, categoryStatus: 'SKIPPED', categorySource: null};
  await bankData({accounts: [{transactions: rows}]});
  const details = transactionDetails(page);
  await openList(page);

  await transactionRow(page, 'Example Shop 3').open.click();
  await expect(details.category).toHaveText('Groceries');
  await expect(categoryStatus(page)).toHaveText('Categorization failed. Choose a category.');
  await animationsSettled(details.root);
  const [statusBox, fieldBox] = [await boxOf(categoryStatus(page)), await boxOf(details.category)];
  expect(statusBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
  expect(statusBox.width).toBeGreaterThan(100);

  await transactionRow(page, 'Example Shop 4').open.click();
  await expect(details.heading('Example Shop 4')).toBeVisible();
  await expect(details.category).toHaveText('Groceries');
  await expect(categoryStatus(page)).toHaveText('Suggested by AI');

  const skipped = transactionRow(page, 'Example Shop 7');
  await expect(skipped.root).not.toContainText('Categorization failed');
  await skipped.open.click();
  await expect(details.heading('Example Shop 7')).toBeVisible();
  await expect(categoryStatus(page)).toHaveText('Uncategorized');
  await expect(details.root).not.toContainText('Categorization failed');
});

test('rows past the AI allowance say Waiting under a note with their count and date, which can be closed, list from its Show button, and can be categorized one at a time until each gets a category', async ({
  page,
  bankData,
}) => {
  test.slow();
  const rows = history();
  const waiting = (index: number, categoryWaitingUntil: string) => ({
    ...rows[index],
    category: null,
    categoryStatus: 'PENDING' as const,
    categorySource: null,
    categoryWaitingUntil,
  });
  rows[2] = waiting(2, '2026-12-03');
  rows[3] = waiting(3, '2027-01-15');
  rows[6] = {...rows[6], category: null, categoryStatus: 'PENDING', categorySource: null};
  const ids = idsOf(await bankData({accounts: [{transactions: rows}]}));
  const lists = recordQueries(page, /\/bank-transactions$/);
  const writes = recordWrites(page);
  const list = transactionList(page);
  const note = list.waitingNote;
  const waitingChip = filterChip(page, 'Waiting');
  const row = (title: string) => transactionRow(page, title);
  const categorize = (id: string) =>
    page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
      data: {category: 'GROCERIES'},
      headers: APP_ORIGIN_HEADERS,
    });
  const addWaiting = async (description: string, categoryWaitingUntil: string) =>
    idsOf(
      await bankData({
        accounts: [
          {
            transactions: [
              shopRow(0, '2026-11-08', {
                description,
                category: null,
                categoryStatus: 'PENDING',
                categorySource: null,
                categoryWaitingUntil,
              }),
            ],
          },
        ],
      }),
    )[0];

  await openList(page);
  await expect(note).toContainText(
    '2 transactions are over the AI limit and will be categorized from 3 Dec. You can choose their categories yourself now. AI allowance',
  );
  const [titleRow, shown] = await Promise.all([boxOf(list.header), boxOf(note)]);
  expect(shown.y - (titleRow.y + titleRow.height)).toBeCloseTo(16, 1);
  await expect(note.getByRole('link', {name: 'AI allowance'})).toHaveAttribute(
    'href',
    '/settings/categories',
  );
  await expect(row('Example Shop 3').line).toHaveText('Waiting');
  await expect(row('Example Shop 4').line).toHaveText('Waiting');
  await expect(row('Example Shop 7').line).toHaveText('Categorizing…');
  await expect(transactionsUncategorized(page, 3)).toBeVisible();

  await note.getByRole('button', {name: 'Show'}).click();
  await expect(page).toHaveURL(/waiting=true/);
  await expect(waitingChip).toBeVisible();
  await expect(note.getByRole('button', {name: 'Show'})).toHaveCount(0);
  await expect(list.rows).toHaveCount(2);
  expect(lists.all.some((params) => params.get('filter[waiting]') === 'true')).toBe(true);
  await expect(note).toBeVisible();

  await list.categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.progress).toHaveText('1 of 2');
  expect(lists.last()?.get('filter[waiting]')).toBe('true');
  expect(lists.last()?.has('filter[uncategorized]')).toBe(false);
  await expect(walk.suggested).toHaveCount(0);
  await walk.skip.click();
  await walk.skip.click();
  await expect(walk.root).toContainText('0 sorted · 2 skipped, still waiting');
  await walk.root.getByRole('button', {name: 'Back to Transactions'}).click();
  await expect(walk.root).toBeHidden();
  await expect(list.rows).toHaveCount(2);

  await row('Example Shop 3').open.click();
  const details = transactionDetails(page);
  await expect(categoryStatus(page)).toHaveText('Waiting until 3 Dec');
  await details.category.click();
  await page.getByRole('option', {name: 'Groceries', exact: true}).click();
  await expect(list.rows).toHaveCount(1);
  await expect(note).toContainText(
    '1 transaction is over the AI limit and will be categorized from 15 Jan 2027. You can choose their categories yourself now. AI allowance',
  );
  await details.close.click();

  await note.getByRole('button', {name: 'Close'}).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(list.rows).toHaveCount(1);
  await expect(note).toHaveCount(0);

  const later = await addWaiting('Example Waiting Later', '2027-02-10');
  await page.reload();
  await expect(list.rows).toHaveCount(2);
  await expect(note).toHaveCount(0);
  expect((await categorize(ids[3])).status()).toBe(200);
  await page.reload();
  await expect(list.rows).toHaveCount(1);
  await expect(note).toHaveCount(0);
  expect((await categorize(later)).status()).toBe(200);
  const last = await addWaiting('Example Waiting Last', '2027-03-01');
  await page.reload();
  await expect(note).toContainText(
    '1 transaction is over the AI limit and will be categorized from 1 Mar 2027. You can choose their categories yourself now. AI allowance',
  );

  await page.setViewportSize({width: 390, height: 844});
  await expect(row('Example Waiting Last').line).toHaveText('Waiting');
  await expectNoHorizontalOverflow(page);
  await row('Example Waiting Last').select.click();
  const dock = selectionDock(page);
  await dock.category.click();
  await page
    .getByRole('dialog', {name: /^Category for/})
    .getByRole('button', {name: 'Groceries'})
    .click();
  await page
    .getByRole('region', {name: /^Change 1 to Groceries/})
    .getByRole('button', {name: 'Change 1'})
    .click();
  await expect(list.rows).toHaveCount(0);
  expect(writes.filter(({id}) => id === 'bulk-category').map(({body}) => body)).toEqual([
    {transactionIds: [last], category: 'GROCERIES', scope: 'SELECTED'},
  ]);
  await waitingChip.click();
  await expect(waitingChip).toHaveCount(0);
  await expect(page).not.toHaveURL(/waiting=/);
});
