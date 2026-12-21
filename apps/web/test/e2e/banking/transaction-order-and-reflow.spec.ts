import type {Page} from '@playwright/test';
import type {
  Account,
  BankImportList,
  BankTransactionTotals,
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {
  API_URL,
  addDataSheet,
  expect,
  filterPanel,
  rowParts,
  sidebar,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {holdRequests, mockApi} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const NOW = new Date('2026-10-01T12:00:00.000Z');
const NEXT_YEAR = new Date('2027-01-15T12:00:00.000Z');
const COFFEE = 'Coffee shop';
const AUGUST: TestBankTransactionInput[] = [
  {amount: '-4.50', transactionDate: '2026-08-24', bookingDate: '2026-08-26', description: COFFEE},
  {
    amount: '100.00',
    transactionDate: '2026-08-19',
    bookingDate: '2026-08-20',
    description: 'Salary',
  },
  {
    amount: '-42.00',
    transactionDate: '2026-08-18',
    bookingDate: '2026-08-19',
    description: 'Long Merchant Name',
  },
  {
    amount: '-12.50',
    transactionDate: '2026-08-17',
    bookingDate: '2026-08-18',
    description: 'Provider purchase',
  },
];

async function phoneList(page: Page, bankData: BankData) {
  await bankData({accounts: [{transactions: AUGUST}]});
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({width: 393, height: 852});
  await page.goto('/transactions');
  return {list: transactionList(page), coffee: transactionRow(page, COFFEE)};
}

test('on a phone, the header buttons are 44px targets in line with the title, and a row is one line with a 36px tile', async ({
  page,
  bankData,
}) => {
  const {list, coffee} = await phoneList(page, bankData);
  await expect(list.title).toBeVisible();
  await expect(list.totals).toBeVisible();
  const [titleBox, ...buttonBoxes] = await Promise.all(
    [
      list.title,
      page.getByRole('button', {name: 'Search', exact: true}),
      filterPanel(page).trigger,
      page.getByRole('button', {name: 'More', exact: true}),
    ].map(boxOf),
  );
  for (const box of buttonBoxes) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height / 2).toBeCloseTo(titleBox.y + titleBox.height / 2, 0);
    expect(box.x + box.width).toBeLessThanOrEqual(393);
  }

  await expect(coffee.line).toHaveText('Categorizing…');
  await expect(coffee.line.locator('svg')).toHaveCount(1);
  await expect(coffee.open.getByRole('paragraph')).toHaveCount(2);
  const [rowBox, tileBox] = await Promise.all([
    boxOf(coffee.root),
    boxOf(coffee.root.getByTestId('merchant-logo-tile')),
  ]);
  expect(Math.round(rowBox.height)).toBe(60);
  expect({width: tileBox.width, height: tileBox.height}).toEqual({width: 36, height: 36});
  await expectNoHorizontalOverflow(page);
});

test('on a phone, Enter opens a row’s details, and closing them returns focus to the row', async ({
  page,
  bankData,
}) => {
  const {coffee} = await phoneList(page, bankData);
  await coffee.open.focus();
  await expect(coffee.open).toBeFocused();
  await coffee.open.press('Enter');
  const details = transactionDetails(page);
  await expect(details.root).toBeVisible();
  await details.close.click();
  await expect(details.root).toBeHidden();
  await expect(coffee.open).toBeFocused();
});

test('on a phone, the order sheet has 44px options, and Largest out first dates each row, with the year once it has passed', async ({
  page,
  bankData,
}) => {
  const {coffee} = await phoneList(page, bankData);
  const orderSheet = await filterPanel(page).open('Newest first', 'Sort by');
  await animationsSettled(orderSheet);
  for (const option of await orderSheet.getByRole('radio').all())
    expect((await boxOf(option)).height).toBeGreaterThanOrEqual(44);
  await expect(orderSheet.getByRole('radio', {name: 'Newest first'})).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await orderSheet.getByRole('radio', {name: 'Largest out first'}).click();
  await filterPanel(page).close();
  expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
    by: 'amount',
    order: 'ASC',
  });
  await expect(page.getByRole('button', {name: 'Remove order: Largest out first'})).toBeVisible();
  await expect(page.getByRole('region', {name: /August/})).toHaveCount(0);
  await expect(coffee.line).toHaveText(/^24 Aug ·Categorizing…$/);

  await page.clock.setFixedTime(NEXT_YEAR);
  await page.reload();
  await expect(coffee.line).toHaveText(/^24 Aug 2026 ·/);
  await expectNoHorizontalOverflow(page);
});

async function chooseOrder(
  page: Page,
  current: string,
  next: string,
  sort: {by: string; order: string},
) {
  const response = page.waitForResponse((reply) => {
    const url = new URL(reply.url());
    return (
      url.pathname.endsWith('/bank-transactions') &&
      url.searchParams.get('sort[by]') === sort.by &&
      url.searchParams.get('sort[order]') === sort.order
    );
  });
  const menu = await filterPanel(page).open(current, 'Sort by');
  const picked = menu.getByRole('radio', {name: current});
  await expect(picked).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => rowTint(picked)).toBe('selection');
  await menu.getByRole('radio', {name: next}).click();
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const [first] = ((await reply.json()) as BankTransactionsResponse).transactions;
  await expect(
    menu.getByRole('listitem').getByRole('button', {name: new RegExp(`^${next}`)}),
  ).toBeVisible();
  await filterPanel(page).close();
  await expect(transactionList(page).rows.first().getByRole('checkbox')).toHaveAccessibleName(
    `Select ${first.displayDescription}`,
  );
}

test.describe('the order of the transaction list', () => {
  test.use({viewport: {width: 1280, height: 720}});

  test.beforeEach(async ({page, bankData}) => {
    await bankData({accounts: [{transactions: AUGUST}]});
    await page.clock.setFixedTime(NOW);
  });

  const sorted = (by: string, order: string) =>
    `/transactions?sort=${encodeURIComponent(JSON.stringify({by, order}))}`;

  test('orders by amount in one flat list, largest in first', async ({page}) => {
    await page.goto('/transactions');
    const list = transactionList(page);
    await expect(transactionRow(page, COFFEE).root).toBeVisible();

    await chooseOrder(page, 'Newest first', 'Largest in first', {by: 'amount', order: 'DESC'});
    expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
      by: 'amount',
      order: 'DESC',
    });
    await expect(list.rows.first()).toContainText('Salary');
    await expect(page.getByRole('region', {name: /August/})).toHaveCount(0);
    await expect(list.sorted).toBeVisible();
    await expect(transactionRow(page, COFFEE).root).toContainText('24 Aug');
  });

  test('orders by amount largest out first', async ({page}) => {
    await page.goto(sorted('amount', 'DESC'));
    const list = transactionList(page);
    await expect(list.rows.first()).toContainText('Salary');

    await chooseOrder(page, 'Largest in first', 'Largest out first', {by: 'amount', order: 'ASC'});
    expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
      by: 'amount',
      order: 'ASC',
    });
    await expect(list.rows.first()).toContainText('Long Merchant Name');
  });

  test('from an order by amount, orders by date oldest first in day groups', async ({page}) => {
    await page.goto(sorted('amount', 'ASC'));
    const list = transactionList(page);
    await expect(list.rows.first()).toContainText('Long Merchant Name');

    await chooseOrder(page, 'Largest out first', 'Oldest first', {by: 'date', order: 'ASC'});
    await expect(list.dayHeadings).toHaveText([
      'Monday 17 August',
      'Tuesday 18 August',
      'Wednesday 19 August',
      'Monday 24 August',
    ]);
  });

  test('orders newest first again, with no order left in the address', async ({page}) => {
    await page.goto(sorted('date', 'ASC'));
    const list = transactionList(page);
    await expect(list.dayHeadings.first()).toHaveText('Monday 17 August');

    await chooseOrder(page, 'Oldest first', 'Newest first', {by: 'date', order: 'DESC'});
    expect(new URL(page.url()).searchParams.has('sort')).toBe(false);
    await expect(list.dayHeadings.first()).toHaveText('Monday 24 August');
  });

  test('an order the list does not offer, given in the address, lists newest first in day groups', async ({
    page,
  }) => {
    await page.goto(sorted('category', 'ASC'));
    await expect(transactionList(page).dayHeadings.first()).toHaveText('Monday 24 August');
    await expect(page.getByRole('button', {name: /^Remove order/})).toHaveCount(0);
  });
});

test('ordered by amount, rows in other currencies keep their own amount and currency', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '100.00',
            bookingDate: '2026-08-24',
            currency: 'RON',
            description: 'Synthetic RON purchase',
          },
          {amount: '30.00', bookingDate: '2026-08-23', description: 'Synthetic EUR purchase'},
        ],
      },
    ],
  });
  await page.goto('/transactions');
  await filterPanel(page).open('Newest first', 'Sort by');
  await page.getByRole('radio', {name: 'Largest in first'}).click();
  await filterPanel(page).close();

  const rows = transactionList(page).rows;
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Synthetic EUR purchase');
  await expect(rowParts(rows.nth(0)).amount).toHaveText('+€30.00');
  await expect(rows.nth(1)).toContainText('Synthetic RON purchase');
  await expect(rowParts(rows.nth(1)).amount).toContainText('RON');
  await expect(rowParts(rows.nth(1)).amount).toContainText('100.00');
});

const LONG_REFERENCE =
  '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/BIC/ABNANL2A/NAME/EXAMPLE-SHOP-BV/REMI/INV-2026-000123456789';

const clippedAmounts = (page: Page) =>
  transactionList(page).rows.evaluateAll((elements) =>
    elements.flatMap((row) => {
      const amounts = row.querySelectorAll('button .numeric');
      const amount = amounts[amounts.length - 1];
      if (!amount) return [];
      const rowBox = row.getBoundingClientRect();
      const amountBox = amount.getBoundingClientRect();
      return amount.scrollWidth > amount.clientWidth + 1 ||
        amountBox.right > rowBox.right + 1 ||
        amountBox.left < rowBox.left
        ? [amount.textContent]
        : [];
    }),
  );

const rowsOffTheirCard = (page: Page) =>
  transactionList(page).rows.evaluateAll((elements) =>
    elements.flatMap((row) => {
      const button = row.getBoundingClientRect();
      const list = row.closest('ul')!;
      const card = list.getBoundingClientRect();
      const style = getComputedStyle(list);
      const [left, right] = [style.borderLeftWidth, style.borderRightWidth].map(parseFloat);
      return Math.abs(button.left - card.left - left) > 0.5 ||
        Math.abs(card.right - right - button.right) > 0.5
        ? [row.textContent]
        : [];
    }),
  );

const outsideDetails = (page: Page) =>
  transactionDetails(page).root.evaluate((element) => {
    const edge = element.getBoundingClientRect().right;
    return [...element.querySelectorAll('*')]
      .filter((node) => node.getBoundingClientRect().right > edge + 1)
      .map((node) => node.textContent?.slice(0, 70));
  });

test('keeps worst-case amounts readable and pending rows marked at every width', async ({
  page,
  bankData,
}) => {
  test.setTimeout(30_000);
  await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-12345678.90',
            bookingDate: '2026-08-24',
            description: 'Synthetic large expense',
          },
          {
            amount: '-12345678.90',
            bookingDate: '2026-08-23',
            currency: 'CHF',
            description: 'Synthetic large refund',
          },
          {
            amount: '-250.00',
            bookingDate: null,
            transactionDate: '2026-08-22',
            pending: true,
            description: LONG_REFERENCE,
          },
          {
            amount: '-0.004',
            bookingDate: '2026-08-21',
            description: 'Synthetic rounding remainder',
          },
        ],
      },
    ],
  });
  await mockApi<BankTransactionTotals>(page, '**/bank-transactions/totals?**', {
    baseCurrency: 'EUR',
    spending: '24691357.80',
    income: '0.00',
    net: '-24691357.80',
    count: 1284,
    excluded: {missingBaseAmount: 0},
  });

  const list = transactionList(page);
  const expense = transactionRow(page, 'Synthetic large expense');
  const refund = transactionRow(page, 'Synthetic large refund');
  const remainder = transactionRow(page, 'Synthetic rounding remainder');
  const pending = list.rows.filter({hasText: '-€250.00'});
  const details = transactionDetails(page);
  for (const viewport of [
    {width: 1440, height: 900},
    {width: 1024, height: 768},
    {width: 768, height: 1024},
    {width: 320, height: 852},
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    await expect(list.rows).toHaveCount(4);
    await expect(list.totalsFigures.first()).toHaveText('1,284 transactions');
    await expect(expense.root).toContainText('-€12,345,678.90');
    await expect(refund.root).toContainText('-CHF 12,345,678.90');
    expect(await rowsOffTheirCard(page)).toEqual([]);
    const card = await boxOf(list.rows.first().locator('xpath=ancestor::ul[1]'));
    expect(card.width).toBeLessThanOrEqual(viewport.width);
    await expect(remainder.root).toContainText('€0.00');
    await expect(remainder.root).not.toContainText('-€0.00');
    await expect(pending.getByText(/Pending/).filter({visible: true})).toHaveCount(1);
    await expect(expense.root.getByText(/Pending/)).toHaveCount(0);
    expect(await clippedAmounts(page)).toEqual([]);
    await expectNoHorizontalOverflow(page);
    for (const row of [expense, refund]) {
      await row.open.click();
      await expect(details.amount).toBeVisible();
      await animationsSettled(details.root);
      const [detailsBox, amountBox] = await Promise.all([
        boxOf(details.root),
        boxOf(details.amount.locator('span')),
      ]);
      expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(
        detailsBox.x + detailsBox.width - 16,
      );
      expect(await outsideDetails(page), `${viewport.width}px`).toEqual([]);
      await details.close.click();
    }
  }
  const phoneCard = await boxOf(list.rows.first().locator('xpath=ancestor::ul[1]'));
  expect([phoneCard.x, phoneCard.x + phoneCard.width]).toEqual([0, 320]);

  await remainder.open.click();
  await expect(details.amount).toHaveText('€0.00');

  await page.setViewportSize({width: 393, height: 852});
  await page.goto('/transactions');
  await rowParts(pending).open.click();
  const title = details.heading(LONG_REFERENCE);
  await expect(title).toBeVisible();
  const [detailsBox, titleBox] = await Promise.all([boxOf(details.root), boxOf(title)]);
  expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(detailsBox.x + detailsBox.width);
});

test('an account without transactions says none are here yet once the list has loaded, and points to connecting a bank', async ({
  page,
  freshAccount: _account,
}) => {
  const releaseList = await holdRequests(page, '**/bank-transactions?**');
  const empty = page.getByRole('heading', {name: 'No transactions yet'});
  try {
    await page.goto('/transactions');
    await expect(sidebar(page).navigation).toBeVisible();
    await expect(empty).toBeVisible();
    await expect(page.getByText('Loading transactions')).toHaveCount(0);
    const connections = page.waitForResponse(/\/bank-connections$/);
    await page.goto('/transactions?search=bakery');
    await (await connections).finished();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(page.getByText('Loading transactions')).toBeAttached();
    await expect(empty).toHaveCount(0);
    await page.goto('/transactions');
  } finally {
    releaseList();
  }
  await expect(empty).toBeVisible();
  await expect(
    page.getByText('Connect a bank and its transactions appear here after the first sync.'),
  ).toBeVisible();
  await page.getByRole('link', {name: 'Connect a bank'}).click();
  await expect(page).toHaveURL(/\/accounts$/);
});

test.describe('an account without bank sync', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('asks for a statement file when there are no transactions yet, at 320px', async ({page}) => {
    await page.setViewportSize({width: 320, height: 700});
    await mockApi<Account>(page, '**/accounts/me', createAccount({bankSyncEnabled: false}));
    await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
    await page.goto('/transactions');

    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    await expect(
      page.getByText('Import a statement file from your bank and its transactions appear here.'),
    ).toBeVisible();
    await expect(page.getByText(/sync|Connect/)).toHaveCount(0);
    expect((await boxOf(page.locator('header').filter({visible: true}).first())).height).toBe(49);
    await expectNoHorizontalOverflow(page);
    await page.getByRole('main').getByRole('button', {name: 'Import a file'}).click();
    await expect(
      addDataSheet(page).root.getByRole('heading', {name: 'Which bank is the file from?'}),
    ).toBeVisible();
  });
});
