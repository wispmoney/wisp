import type {Page} from '@playwright/test';
import type {ClosedTask, TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {TODAY, history, shopRow} from '../../data/test-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  categorizeWalk,
  expect,
  filterPanel,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
  pageScroller,
  visibleText,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {readSavedData, refocus} from '../../utils/saved-data';
import {pressUntil} from '../../utils/transaction-category';
import {chooseCategory} from '../../utils/transaction-details';
import {
  filterChip,
  showUncategorized,
  transactionsUncategorized,
  uncategorizedChip,
} from '../../utils/transaction-filters';

const HISTORY_TOTALS =
  'In this view Spending €1,190.00 Income €25.00 Left over -€1,165.00 120 transactions';
const SHOPPING_TOTALS =
  'In this view Spending €400.00 Income €0.00 Left over -€400.00 40 transactions';
const CLOSED_TASKS = `${API_URL}/closed-tasks`;
const SAVINGS_IBAN = 'NL91ABNA0417164300';

test.use({timezoneId: 'Europe/Amsterdam'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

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

const idsOf = (data: TestBankDataResponse) => data.bankAccounts[0].transactionIds;

async function openList(page: Page, path = '/transactions') {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(path);
}

async function uncategorizedHistory(page: Page, bankData: BankData) {
  const rows = history();
  rows[4] = {...rows[4], description: rows[1].description};
  const ids = idsOf(await bankData({accounts: [{transactions: rows}]}));
  return {
    ids,
    list: transactionList(page),
    lists: recordQueries(page, /\/bank-transactions$/),
    dayTotals: recordQueries(page, /\/bank-transactions\/day-totals$/),
    writes: recordWrites(page),
    rail: page.getByRole('complementary', {name: 'Transaction details'}),
    details: transactionDetails(page),
  };
}

test('opens a row’s details beside the list in place of the totals, keeps them open over a reload, opens another, and Close brings the totals back; beside a short list they sit at the same height', async ({
  page,
  bankData,
}) => {
  const {ids, list, rail, details} = await uncategorizedHistory(page, bankData);
  await openList(page);
  await expect(list.rows).toHaveCount(50);
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  const fullList = await boxOf(list.day('Tuesday 10 November'));

  const opened = transactionRow(page, 'Example Shop 3').open;
  await opened.click();
  await expect(page).toHaveURL(new RegExp(`transactionId=${ids[2]}`));
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await expect(opened).toHaveAttribute('aria-current', 'true');
  await expect
    .poll(async () => {
      const [day, railBox, pageRight] = await Promise.all([
        boxOf(list.day('Tuesday 10 November')),
        boxOf(rail),
        page.evaluate(() => document.body.getBoundingClientRect().right),
      ]);
      return {
        beside: railBox.x >= day.x + day.width,
        sameList: day.width === fullList.width,
        inView:
          railBox.y >= 0 &&
          railBox.y + railBox.height <= 900 &&
          railBox.x + railBox.width <= pageRight,
      };
    })
    .toEqual({beside: true, sameList: true, inView: true});
  await expect(list.totals).toHaveCount(0);
  await page.reload();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await transactionRow(page, 'Example Shop 4').open.click();
  await expect(details.heading('Example Shop 4')).toBeVisible();
  const besideLongList = (await boxOf(rail)).y;
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(rail).toHaveCount(0);
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
  expect((await boxOf(list.day('Tuesday 10 November'))).width).toBe(fullList.width);
  await openList(page, '/transactions?search=Example%20Shop%2050');
  await transactionRow(page, 'Example Shop 50').open.click();
  await expect(details.heading('Example Shop 50')).toBeVisible();
  await expect(list.rows).toHaveCount(1);
  expect(
    layoutShifts(besideLongList, (await boxOf(rail)).y),
    'the details beside a short list',
  ).toEqual([]);
});

test('an older needsAttention link lists the uncategorized rows at their current address, and the Uncategorized chip removes the filter', async ({
  page,
  bankData,
}) => {
  const {list} = await uncategorizedHistory(page, bankData);
  await openList(page, '/transactions?needsAttention=true');
  await expect(page).toHaveURL(/[?&]uncategorized=true/);
  await expect(page).not.toHaveURL(/needsAttention/);
  await expect(list.rows).toHaveCount(3);
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
});

test('the uncategorized count under the search line lists the uncategorized rows', async ({
  page,
  bankData,
}) => {
  const {list, lists} = await uncategorizedHistory(page, bankData);
  await openList(page);
  await expect(transactionsUncategorized(page, 3)).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await showUncategorized(page);
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(uncategorizedChip(page)).toHaveCount(0);
  await expect(list.rows).toHaveCount(3);
  expect(lists.last()?.get('filter[uncategorized]')).toBe('true');
  await expect(list.totalsCount).toHaveText('3 transactions');
  for (const row of [
    transactionRow(page, 'Example Shop 2').root.nth(0),
    transactionRow(page, 'Example Shop 2').root.nth(1),
    transactionRow(page, 'Example Shop 6').root,
  ])
    await expect(rowParts(row).line).toHaveText('Uncategorized');
});

test('a category chosen for an uncategorized row in the rail, with its similar transaction ticked, saves both, and they leave the list once the list is read again', async ({
  page,
  bankData,
}) => {
  const {ids, list, writes, details} = await uncategorizedHistory(page, bankData);
  await openList(page, '/transactions?uncategorized=true');
  await transactionRow(page, 'Example Shop 2').root.first().getByRole('button').click();
  await expect(details.category).toHaveText('CategoryChoose a category');
  await details.category.click();
  await expect(details.option('Uncategorized')).toHaveCount(0);
  await details.findCategory.fill('groc');
  await expect(page.getByRole('option')).toHaveText(['Groceries']);
  await details.option('Groceries').click();
  await expect(details.similar.getByRole('checkbox')).toHaveCount(1);
  await details.similar.getByRole('checkbox').click();
  const release = await holdRequests(page, /\/bank-transactions\?/, {
    when: () => writes.length > 0,
  });
  await details.button('Update 2 transactions').click();
  try {
    await expect.poll(() => writes.length).toBe(1);
    await expect(transactionRow(page, 'Example Shop 2').root).toHaveCount(1);
  } finally {
    release();
  }
  await expect(transactionRow(page, 'Example Shop 2').root).toHaveCount(0);
  await expect(details.category).toContainText('Groceries');
  expect(writes).toEqual([
    {
      id: ids[1],
      body: {
        category: 'GROCERIES',
        followUps: [{transactionId: ids[4], category: 'GROCERIES'}],
        saveId: expect.any(String) as unknown,
      },
    },
  ]);
  await expect(list.rows).toHaveCount(1);
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  await filterChip(page, 'Uncategorized').click();
  await expect(uncategorizedChip(page)).toHaveText('1 uncategorized');
});

test('Escape closes the rail and takes the transaction out of the address', async ({
  page,
  bankData,
}) => {
  const {ids, rail, details} = await uncategorizedHistory(page, bankData);
  await openList(page, `/transactions?transactionId=${ids[1]}`);
  await expect(details.heading('Example Shop 2')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rail).toHaveCount(0);
  await expect(page).not.toHaveURL(/transactionId/);
});

test('a row open in the rail stays open over the full list when the Uncategorized chip is removed, and closing it leaves the count under the search line', async ({
  page,
  bankData,
}) => {
  const {list, details} = await uncategorizedHistory(page, bankData);
  await openList(page, '/transactions?uncategorized=true');
  await transactionRow(page, 'Example Shop 6').open.click();
  await expect(details.heading('Example Shop 6')).toBeVisible();
  await filterChip(page, 'Uncategorized').click();
  await expect(page).not.toHaveURL(/uncategorized/);
  await expect(list.rows).toHaveCount(50);
  await expect(details.heading('Example Shop 6')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect(filterChip(page, 'Uncategorized')).toHaveCount(0);
  await expect(uncategorizedChip(page)).toHaveText('3 uncategorized');
  await expect.poll(() => visibleText(list.totals)).toBe(HISTORY_TOTALS);
});

test('the Category filter offers no Uncategorized, and a picked category stays in the address over a reload until its chip is removed', async ({
  page,
  bankData,
}) => {
  const {list, dayTotals} = await uncategorizedHistory(page, bankData);
  await openList(page);
  const filters = filterPanel(page);
  await filters.open('Category');
  await expect(filters.option('Uncategorized')).toHaveCount(0);
  await filters.option('Shopping').click();
  await filters.close();
  await expect(page).toHaveURL(/categories=%5B%22SHOPPING%22%5D/);
  await expect.poll(() => visibleText(list.totals)).toBe(SHOPPING_TOTALS);
  expect(dayTotals.last()?.get('filter[categories][]')).toBe('SHOPPING');
  await page.reload();
  await expect(filterChip(page, 'Shopping')).toBeVisible();
  await filterChip(page, 'Shopping').click();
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
  await transactionRow(page, 'Example Shop 1').open.click();
  await expect(details.heading('Example Shop 1')).toBeVisible();
  await page.reload();
  await expect(details.heading('Example Shop 1')).toBeVisible();
  await details.close.click();
  await expect(page).not.toHaveURL(/transactionId/);
  await expect.poll(() => visibleText(list.totals)).toMatch(/^In this view Spending /);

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
  await expect(list.totalsCount).toHaveText('3 transactions');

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

test('with every transaction categorized, the list says so in place of a count, and a link to the uncategorized rows says all categorized', async ({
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
  await expect(page.getByText('All categorized', {exact: true})).toBeVisible();
  await page.goto('/transactions?uncategorized=true');
  await expect(page.getByRole('heading', {name: 'All categorized'})).toBeVisible();
  await expect(list.categorize).toHaveCount(0);
  await expect(list.rows).toHaveCount(0);
});

async function waitingHistory(page: Page, bankData: BankData) {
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

  return {ids, lists, writes, list, note, waitingChip, row, categorize, addWaiting};
}

test('rows past the AI allowance say Waiting under a note with their count, the first date and a link to the allowance', async ({
  page,
  bankData,
}) => {
  const {list, note, row} = await waitingHistory(page, bankData);
  await openList(page);
  await expect(note.getByRole('heading')).toHaveText(
    '2 transactions will be categorized from 3 Dec.',
  );
  await expect(note).toContainText(
    'You can choose their categories yourself now. AI allowance in Preferences',
  );
  const [searchLine, shown] = await Promise.all([boxOf(list.toolbar), boxOf(note)]);
  expect(shown.y).toBeGreaterThanOrEqual(searchLine.y + searchLine.height);
  await expect(note.getByRole('link', {name: 'AI allowance in Preferences'})).toHaveAttribute(
    'href',
    '/settings/preferences',
  );
  await expect(row('Example Shop 3').line).toHaveText('Waiting');
  await expect(row('Example Shop 4').line).toHaveText('Waiting');
  await expect(row('Example Shop 7').line).toHaveText('Categorizing…');
  await expect(transactionsUncategorized(page, 3)).toBeVisible();
});

const REVIEW_COUNTS = '**/bank-transactions/review-counts';
const loadingHeading = (page: Page) =>
  page.getByRole('main').locator('[aria-busy="true"] [data-group-heading]').first();

async function openWithLateCounts(page: Page, width: number) {
  await page.setViewportSize({width, height: 844});
  await page.clock.setFixedTime(TODAY);
  const release = await holdRequests(page, REVIEW_COUNTS);
  const listed = page.waitForResponse(/\/bank-transactions\?/);
  await page.goto('/transactions');
  await (await listed).finished();
  return release;
}

for (const width of [320, 390, 1440]) {
  test(`at ${width}px the rows wait for a waiting note that comes a little late, and both show together`, async ({
    page,
    bankData,
  }) => {
    const {list, note} = await waitingHistory(page, bankData);
    const release = await openWithLateCounts(page, width);
    try {
      await nextFrames(page);
      await expect(loadingHeading(page)).toBeVisible();
      await expect(list.rows).toHaveCount(0);
    } finally {
      release();
    }
    await expect(list.rows).toHaveCount(50);
    await expect(note.getByRole('heading')).toBeVisible();
  });

  test(`at ${width}px a waiting note that comes after the rows leaves them in place, and shows on the next visit`, async ({
    page,
    bankData,
  }) => {
    const {list, note} = await waitingHistory(page, bankData);
    const release = await openWithLateCounts(page, width);
    let place;
    try {
      await expect(list.rows).toHaveCount(50);
      place = await boxOf(list.dayHeadings.first());
    } finally {
      release();
    }
    await expect(transactionsUncategorized(page, 3)).toBeVisible();
    await nextFrames(page);
    expect(layoutShifts(place, await boxOf(list.dayHeadings.first()))).toEqual([]);
    await page.reload();
    await expect(note.getByRole('heading')).toBeVisible();
  });
}

test('with nothing waiting for a date, late counts bring the rows in where the grey ones stood', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const list = transactionList(page);
  const release = await openWithLateCounts(page, 390);
  let grey;
  try {
    grey = await boxOf(loadingHeading(page));
  } finally {
    release();
  }
  await expect(list.rows).toHaveCount(50);
  const {x, y} = await boxOf(list.dayHeadings.first().locator('xpath=..'));
  expect(layoutShifts({x: grey.x, y: grey.y}, {x, y})).toEqual([]);
});

test('going offline ends the wait for the waiting note, and the rows show at once', async ({
  page,
  context,
  bankData,
}) => {
  const {list} = await waitingHistory(page, bankData);
  await page.clock.install({time: TODAY});
  const releaseCounts = await holdRequests(page, REVIEW_COUNTS);
  const releaseList = await holdRequests(page, /\/bank-transactions\?/);
  let areRowsIn = false;
  page.on('request', (request) => (areRowsIn ||= request.url().includes('/day-totals?')));
  try {
    await page.goto('/transactions');
    await expect.poll(() => releaseList.held.length).toBeGreaterThan(0);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    releaseList();
    await expect
      .poll(async () => {
        await page.clock.runFor(20);
        return areRowsIn;
      })
      .toBe(true);
    await expect(loadingHeading(page)).toBeVisible();
    await expect(list.rows).toHaveCount(0);
    await context.setOffline(true);
    await expect(list.rows).toHaveCount(50);
  } finally {
    releaseList();
    releaseCounts();
  }
});

for (const width of [320, 390, 1440])
  test(`at ${width}px a waiting note whose rows were categorized elsewhere loses its words but keeps its room, and a new one waits for the next visit`, async ({
    page,
    bankData,
  }) => {
    const {ids, list, note, row, categorize, addWaiting} = await waitingHistory(page, bankData);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 844});
    await page.goto('/transactions');
    await expect(list.rows).toHaveCount(50);
    await expect(note.getByRole('heading')).toBeVisible();
    const place = await boxOf(list.dayHeadings.first());
    for (const id of [ids[2], ids[3]]) expect((await categorize(id)).status()).toBe(200);
    await page.clock.setFixedTime(new Date(TODAY).getTime() + 5 * 60_000);
    await refocus(page);
    await expect(transactionsUncategorized(page, 3)).toBeVisible();
    await expect(note).toHaveCount(0);
    await nextFrames(page);
    expect(layoutShifts(place, await boxOf(list.dayHeadings.first()))).toEqual([]);
    await addWaiting('Example Waiting Later', '2027-02-10');
    const counts = page.waitForResponse(REVIEW_COUNTS);
    await page.clock.setFixedTime(new Date(TODAY).getTime() + 10 * 60_000);
    await refocus(page);
    await counts;
    await expect(row('Example Waiting Later').open).toBeVisible();
    await nextFrames(page);
    await expect(note).toHaveCount(0);
    await page.clock.setFixedTime(new Date(TODAY).getTime() + 11 * 60_000);
    await expect
      .poll(async () => {
        const saved = await readSavedData(page);
        return saved?.clientState.queries.map(({state}) => state.data);
      })
      .toContainEqual(expect.objectContaining({waiting: 1, waitingUntil: '2027-02-10'}));
    await page.reload();
    await expect(note.getByRole('heading')).toContainText('1 transaction will be categorized from');
  });

test('at 570px a waiting note whose words grow a line leaves the rows in place', async ({
  page,
  bankData,
}) => {
  const {ids, list, note, categorize} = await waitingHistory(page, bankData);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 570, height: 844});
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(50);
  const heading = note.getByRole('heading');
  await expect(heading).toContainText('2 transactions will be categorized');
  const [place, words] = await Promise.all([list.dayHeadings.first(), heading].map(boxOf));
  expect((await categorize(ids[2])).status()).toBe(200);
  await page.clock.setFixedTime(new Date(TODAY).getTime() + 5 * 60_000);
  await refocus(page);
  await expect(heading).toContainText('from 15 Jan 2027');
  expect((await boxOf(heading)).height).toBeGreaterThan(words.height + 10);
  expect(layoutShifts(place, await boxOf(list.dayHeadings.first()))).toEqual([]);
});

test('the waiting note’s Show lists the waiting rows under a Waiting chip and keeps the note', async ({
  page,
  bankData,
}) => {
  const {lists, list, note, waitingChip} = await waitingHistory(page, bankData);
  await openList(page);
  await note.getByRole('button', {name: 'Show'}).click();
  await expect(page).toHaveURL(/waiting=true/);
  await expect(waitingChip).toBeVisible();
  await expect(note.getByRole('button', {name: 'Show'})).toHaveCount(0);
  await expect(list.rows).toHaveCount(2);
  expect(lists.all.some((params) => params.get('filter[waiting]') === 'true')).toBe(true);
  await expect(note).toBeVisible();
});

test('Categorize on the waiting rows steps through them without suggestions, and skipping both leaves them waiting', async ({
  page,
  bankData,
}) => {
  const {lists, list} = await waitingHistory(page, bankData);
  await openList(page, '/transactions?waiting=true');
  await list.categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.left).toHaveText('2 transactions left');
  expect(lists.last()?.get('filter[waiting]')).toBe('true');
  expect(lists.last()?.has('filter[uncategorized]')).toBe(false);
  await expect(walk.suggested).toHaveCount(0);
  await walk.skip.click();
  await expect(walk.left).toHaveText('1 transaction left');
  await pressUntil(walk.skip, walk.root.getByRole('heading', {name: '2 transactions skipped'}));
  await expect(walk.whereItWent.getByRole('listitem')).toContainText(['Waiting', 'Waiting']);
  await walk.finish.click();
  await expect(walk.root).toBeHidden();
  await expect(list.rows).toHaveCount(2);
});

test('a waiting row given a category in the rail leaves the waiting list, and the note moves to the next date', async ({
  page,
  bankData,
}) => {
  const {list, note, row} = await waitingHistory(page, bankData);
  await openList(page, '/transactions?waiting=true');
  await row('Example Shop 3').open.click();
  const details = transactionDetails(page);
  await expect(details.category).toContainText('Waiting');
  await chooseCategory(page, 'Groceries');
  await details.update.click();
  await expect(list.rows).toHaveCount(1);
  await expect(note.getByRole('heading')).toHaveText(
    '1 transaction will be categorized from 15 Jan 2027.',
  );
  await expect(note).toContainText(
    'You can choose its category yourself now. AI allowance in Preferences',
  );
});

test('a closed waiting note gives its room back and stays closed over reloads while the rows it counted are categorized, and shows again after 30 days for a row that waits later', async ({
  page,
  bankData,
}) => {
  const {ids, list, note, categorize, addWaiting} = await waitingHistory(page, bankData);
  expect((await categorize(ids[2])).status()).toBe(200);
  await openList(page, '/transactions?waiting=true');
  await expect(list.rows).toHaveCount(1);
  const heading = list.dayHeadings.first();
  const {y: under} = await boxOf(heading);
  const saved = page.waitForResponse(
    (response) => response.url() === CLOSED_TASKS && response.request().method() === 'PUT',
  );
  await note.getByRole('button', {name: 'Close'}).click();
  await expect(note).toHaveCount(0);
  const {closedAt} = (await (await saved).json()) as ClosedTask;
  await expect.poll(async () => (await boxOf(heading)).y).toBeLessThan(under - 40);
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
  await addWaiting('Example Waiting Last', '2029-03-01');
  await page.reload();
  await expect(list.rows).toHaveCount(1);
  await expect(note).toHaveCount(0);
  await page.clock.setFixedTime(Date.parse(closedAt) + 31 * 24 * 60 * 60 * 1000);
  await page.reload();
  await expect(note.getByRole('heading')).toHaveText(
    '1 transaction will be categorized from 1 Mar 2029.',
  );
  await expect(note).toContainText(
    'You can choose its category yourself now. AI allowance in Preferences',
  );
});

test('a waiting note that fails to close comes back in its place, and says so', async ({
  page,
  bankData,
}) => {
  const {list, note} = await waitingHistory(page, bankData);
  await openList(page);
  await expect(note).toBeVisible();
  const place = await boxOf(list.dayHeadings.first());
  await errorReply(page, CLOSED_TASKS, {method: 'PUT', times: 1});
  const release = await holdRequests(page, CLOSED_TASKS, {method: 'PUT'});
  const close = note.getByRole('button', {name: 'Close'});
  try {
    await close.click();
    await expect(note).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText("Couldn't close the task. Try again.")).toBeVisible();
  await expect(note).toBeVisible();
  expect(layoutShifts(place, await boxOf(list.dayHeadings.first()))).toEqual([]);
  await close.click();
  await expect(note).toHaveCount(0);
});

test('a waiting note closes also while the closed tasks fail to load', async ({page, bankData}) => {
  const {list, note} = await waitingHistory(page, bankData);
  await rateLimited(page, CLOSED_TASKS, {method: 'GET'});
  await openList(page);
  await expect(list.rows).toHaveCount(50);
  const saved = page.waitForResponse(
    (response) => response.url() === CLOSED_TASKS && response.request().method() === 'PUT',
  );
  await note.getByRole('button', {name: 'Close'}).click();
  await (await saved).finished();
  await nextFrames(page);
  await expect(note).toHaveCount(0);
});

test.describe('on a touch phone', () => {
  test.use({hasTouch: true});

  test('a waiting row categorized from the selection bar leaves the list', async ({
    page,
    bankData,
  }) => {
    const {ids, writes, list, row, categorize, addWaiting} = await waitingHistory(page, bankData);
    for (const id of [ids[2], ids[3]]) expect((await categorize(id)).status()).toBe(200);
    const last = await addWaiting('Example Waiting Last', '2027-03-01');
    await openList(page, '/transactions?waiting=true');
    await page.setViewportSize({width: 390, height: 844});
    await expect(row('Example Waiting Last').line).toHaveText(/^Waiting(\s· |$)/);
    await expectNoHorizontalOverflow(page);
    const bulk = bulkEditing(page);
    await bulk.start();
    await row('Example Waiting Last').open.tap();
    await bulk.category.tap();
    await bulk.option('Groceries').tap();
    await bulk.save.tap();
    await expect(list.rows).toHaveCount(0);
    expect(writes.filter(({id}) => id === 'bulk-category').map(({body}) => body)).toEqual([
      {
        transactionIds: [last],
        category: 'GROCERIES',
        followUps: [],
        saveId: expect.any(String) as unknown,
      },
    ]);
  });
});

test('the Waiting chip clears the filter', async ({page, bankData}) => {
  const {list, waitingChip} = await waitingHistory(page, bankData);
  await openList(page, '/transactions?waiting=true');
  await expect(list.rows).toHaveCount(2);
  await waitingChip.click();
  await expect(waitingChip).toHaveCount(0);
  await expect(page).not.toHaveURL(/waiting=/);
  await expect(list.rows).toHaveCount(50);
});
