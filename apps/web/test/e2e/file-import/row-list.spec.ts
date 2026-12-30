import type {Locator} from '@playwright/test';
import type {BankTransactionsResponse} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {API_URL, expect, statementImport, test} from '../../fixtures';
import {
  failLaterPages,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  mockBankConnections,
} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  statement,
} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  wheelIntoView,
} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  camt053,
  daysAgo,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';

const holder = {
  bankName: 'Example Bank',
  accounts: [
    {
      name: 'Example Holder',
      iban: EXAMPLE_IBAN,
      transactions: [
        {amount: '-35.50', bookingDate: '2026-05-20', description: 'Example Market'},
        {
          amount: '-20.00',
          bookingDate: '2026-06-10',
          description: 'Example Shop',
          entryReference: 'BANK-REF-1',
        },
      ],
    },
  ],
};
const STATEMENTS = [
  statementFile(
    'statement-may.xml',
    camt053({
      entries: [
        {amount: '2500.00', day: '2026-05-04', info: 'Example Employer'},
        {amount: '-35.50', day: '2026-05-20', info: 'Example Market'},
      ],
    }),
  ),
  statementFile(
    'statement-june.xml',
    camt053({
      entries: [
        {amount: '-20.00', day: '2026-06-10', info: 'Example Shop', reference: 'FILE-REF-2'},
        {amount: '-7.25', day: '2026-06-12', info: 'Example Kiosk'},
        {amount: '-12.50', day: '2026-07-20', info: 'Example Cafe'},
      ],
    }),
  ),
];

async function expectNoMarks(rows: Locator) {
  await expect(rows.locator('svg, img')).toHaveCount(0);
  const [row, name] = [
    await boxOf(rows.first()),
    await boxOf(rows.first().getByText('Example Cafe')),
  ];
  expect(name.x).toBe(row.x);
}

test('the rows of chosen files are found by name, date and amount before importing, and Back leads to the check with the search kept and nothing of it saved', async ({
  page,
  bankData,
}) => {
  await bankData(holder);
  const sent = await watchImportPosts(page);
  await page.goto('/accounts');
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles(STATEMENTS);
  await files.fileRows.click();

  const {heading, search, count, rows} = files.rowList;
  await expect(heading).toBeFocused();
  await expect(count).toHaveText('5 transactions');
  await expect(rows).toContainText([
    'Example Cafe',
    'Example Kiosk',
    'Example Shop',
    'Example Market',
    'Example Employer',
  ]);
  await animationsSettled(files.sheet);
  await expectNoMarks(rows);
  for (const [text, row] of [
    ['market', /Example Market.*Already in Wisp/],
    ['10-06-2026', /Example Shop.*Possible duplicate/],
    ['7,25', /Example Kiosk.*12 Jun.*7\.25/],
  ] as const) {
    await search.fill(text);
    await expect(count).toHaveText('1 of 5 transactions');
    await expect(rows).toHaveText([row]);
  }
  await search.fill('no such shop');
  await expect(files.sheet.getByText('No matches for "no such shop"')).toBeVisible();
  await expect(files.importButton).toHaveAccessibleName('Import 3 transactions');
  await files.sheet.getByRole('button', {name: 'Clear search'}).last().click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(5);

  await search.fill('kiosk');
  await expect(rows).toHaveCount(1);
  await files.back.click();
  await expect(files.fileRows).toBeFocused();
  await files.leave();
  await files.reopen();
  await files.fileRows.click();
  await expect(search).toHaveValue('kiosk');
  await expect(rows).toHaveCount(1);
  const saved = await page.evaluate(() =>
    JSON.stringify([{...localStorage}, {...sessionStorage}, history.state, location.href]),
  );
  expect(saved.toLowerCase()).not.toContain('kiosk');
  expect([sent.previews.length, sent.uploads.length]).toEqual([1, 0]);
});

test('the transactions an import added are found by name, date and amount from its summary', async ({
  page,
  bankData,
}) => {
  await bankData(holder);
  await page.goto('/accounts');
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles(STATEMENTS);
  await importFound(files.sheet);
  await files.importedRows.click();

  const {heading, search, count, rows} = files.rowList;
  await expect(heading).toBeFocused();
  await expect(count).toHaveText('3 transactions');
  await expect(rows).toContainText(['Example Cafe', 'Example Kiosk', 'Example Employer']);
  await expect(rows.first().locator('svg')).toHaveCount(1);
  for (const [text, name] of [
    ['kiosk', 'Example Kiosk'],
    ['20 July 2026', 'Example Cafe'],
    ['2500', 'Example Employer'],
  ]) {
    await search.fill(text);
    await expect(count).toHaveText('1 of 3 transactions');
    await expect(rows).toContainText([name]);
  }
  await search.fill('market');
  const noMatches = files.sheet.getByText(/^No matches for/);
  await expect(noMatches).toHaveText('No matches for "market"');
  const release = await holdRequests(page, '**/bank-transactions?**');
  try {
    await search.fill('employer');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(noMatches).toHaveText('No matches for "market"');
  } finally {
    release();
  }
  await expect(rows).toContainText(['Example Employer']);
  await files.back.click();
  await expect(files.importedRows).toBeFocused();
});

const ROWS = 20_000;

const AT_ONCE = 2000;

test.describe('a drop of 20,000 rows, against a mocked API', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  for (const size of [
    {width: 320, height: 700},
    {width: 1000, height: 800},
    {width: 1000, height: 500},
  ])
    test(`at ${size.width}×${size.height} its rows open, grow and are searched beside a still import button, which imports them from there`, async ({
      page,
      baseURL,
    }) => {
      await page.clock.setFixedTime(TODAY);
      await routeMockedBankApp(page, baseURL);
      await mockBankConnections(page, [MOCK_CONNECTION]);
      const summary = importSummary({
        filesCount: 1,
        rowsParsed: ROWS,
        rowsAdded: ROWS,
        rowsAlreadyPresent: 0,
        rowsDoubtful: 0,
      });
      await mockFileImport(page, {
        uploads: [
          Object.assign((route: Parameters<typeof fulfillError>[0]) => fulfillError(route, 500), {
            summary,
          }),
          created(summary),
        ],
      });
      await mockApi<BankTransactionsResponse>(page, `${API_URL}/bank-transactions?*`, {
        transactions: [createBankTransaction()],
        total: ROWS - 3,
      });
      await page.setViewportSize(size);
      await page.goto('/accounts');
      const dialog = await openImport(page);
      const files = statementImport(page);
      const {count, rows, search, heading} = files.rowList;
      await files.fileInput.setInputFiles([statement('a.xml')]);
      await files.fileRows.click();

      await expect(count).toHaveText('20,000 transactions', {timeout: AT_ONCE});
      await expect(rows).toHaveCount(50);
      await animationsSettled(dialog);
      const importAt = await boxOf(files.importButton);
      await wheelIntoView(page, rows.nth(49));
      await expect(rows).toHaveCount(100);
      await expect(files.importButton).toBeInViewport({ratio: 1});
      await expectNoHorizontalOverflow(page);
      await search.press('Tab');
      await page.keyboard.press('End');
      await expect(rows).toHaveCount(150, {timeout: AT_ONCE});
      await search.fill('payment 19999');
      await expect(count).toHaveText('1 of 20,000 transactions', {timeout: AT_ONCE});
      await expect(rows).toContainText(['Example payment 19999']);
      await expect(rows).toBeInViewport();
      await expect(files.importButton).toHaveAccessibleName('Import 20,000 transactions');
      expect(await boxOf(files.importButton)).toEqual(importAt);

      await files.importButton.click();
      await expect(files.checkHeading).toBeVisible();
      await expect(files.alert).toContainText("Couldn't import");
      await files.fileRows.click();
      await expect(search).toHaveValue('payment 19999');
      await dialog.getByRole('button', {name: 'Try again'}).click();
      await expect(dialog.getByRole('heading', {name: 'Statement imported'})).toBeVisible();

      await files.importedRows.click();
      await expect(heading).toBeFocused();
      await expect(search).toHaveValue('');
      await expect(dialog.getByText('19,997 of 20,000 are still in this import.')).toBeVisible();
      await page.goBack();
      await expect(files.importedRows).toBeFocused();
      await page.goBack();
      await expect(
        dialog.getByRole('heading', {name: 'Get your file from your bank'}),
      ).toBeVisible();
    });
});

test('the transactions of an import load as they are scrolled, after a refused page and a reload too, scroll alone from 1000px, and say when they cannot be searched offline', async ({
  page,
  freshAccount: _account,
}) => {
  const file = statementFile(
    'statement.xml',
    camt053({
      entries: Array.from({length: 60}, (_, index) => ({
        amount: `-${index + 1}.25`,
        day: daysAgo(index),
        info: `Example Shop ${index + 1}`,
      })),
    }),
  );
  const later = await failLaterPages(page, `${API_URL}/bank-transactions?*`, (params) =>
    params.has('filter[bankImportId]') && params.get('pagination[pageIndex]') !== '0'
      ? params.get('pagination[pageIndex]')
      : null,
  );
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/accounts');
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles([file]);
  await importFound(files.sheet);
  await files.importedRows.click();
  const {count, rows, search} = files.rowList;
  await expect(count).toHaveText('60 transactions');
  await expect(rows).toHaveCount(50);
  await wheelIntoView(page, rows.nth(49));
  const tryAgain = files.sheet.getByRole('button', {name: 'Try again'});
  await expect(files.alert).toContainText("Couldn't load more transactions.");
  later.failing = false;
  await tryAgain.click();
  await expect(rows).toHaveCount(60);

  await wheelIntoView(page, rows.nth(40));
  const {y} = await boxOf(search);
  await search.fill('shop 6');
  await expect(rows).toContainText(['Example Shop 6', 'Example Shop 60']);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toBeInViewport({ratio: 1});
  expect((await boxOf(search)).y).toBe(y);

  await page.reload();
  await expect(count).toHaveText('60 transactions');
  await expect(rows.first()).toContainText('Example Shop 1');

  await page.setViewportSize({width: 1280, height: 640});
  const list = files.sheet.getByRole('group', {name: 'Imported transactions'});
  const hidden = (part: Locator) => part.evaluate((box) => box.scrollHeight - box.clientHeight);
  await expect
    .poll(() => hidden(files.sheet), 'the page is no taller than its window')
    .toBeLessThanOrEqual(0);
  expect(await hidden(list)).toBeGreaterThan(0);
  await rows.first().hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => list.evaluate((box) => box.scrollTop)).toBe(300);
  await expect(search).toBeInViewport({ratio: 1});
  await page.setViewportSize({width: 390, height: 844});

  await search.fill('shop 60');
  await expect(rows).toContainText(['Example Shop 60']);

  await page.context().setOffline(true);
  await search.fill('shop 59');
  await expect(files.sheet.getByText("You're offline", {exact: true})).toBeVisible();
  await page.context().setOffline(false);
  await expect(count).toHaveText('1 of 60 transactions');
  await expect(rows).toContainText(['Example Shop 59']);
});

test('an import whose transactions have all left it says so and leads to Transactions', async ({
  page,
  freshAccount: _account,
}) => {
  const summary = importSummary({rowsAdded: 12});
  await mockFileImport(page, {imports: [summary]});
  const release = await holdRequests(page, `${API_URL}/bank-transactions?*`, {
    then: (route) => fulfillJson<BankTransactionsResponse>(route, {transactions: [], total: 0}),
  });
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(`/add-data?step=rows&import=${summary.id}`);
  const files = statementImport(page);
  const button = files.sheet.getByRole('button', {name: 'Go to Home'});
  let place: Awaited<ReturnType<typeof boxOf>>;
  try {
    await expect(files.sheet.getByRole('status', {name: 'Loading transactions'})).toBeVisible();
    await animationsSettled(files.sheet);
    place = await boxOf(button);
  } finally {
    release();
  }
  await expect(
    files.sheet.getByRole('heading', {name: 'No transactions left in this import'}),
  ).toBeVisible();
  await expect(files.sheet.getByText(/^It added 12\stransactions\./)).toBeVisible();
  await expect(files.rowList.search).toHaveCount(0);
  expect(await boxOf(button)).toEqual(place);
  await files.sheet.getByRole('link', {name: 'Open Transactions'}).click();
  await expect(page).toHaveURL(/\/transactions$/);
});
