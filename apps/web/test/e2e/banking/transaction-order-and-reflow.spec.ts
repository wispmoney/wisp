import type {Locator, Page} from '@playwright/test';
import {TAG_COLORS} from '@wisp/contracts';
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
import {TODAY, history} from '../../data/test-bank-data.data';
import {
  API_URL,
  addDataPage,
  expect,
  filterPanel,
  rowParts,
  sidebar,
  sortMenu,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillJson, holdRequests, mockApi, worstCaseReply} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectNoHorizontalOverflow,
} from '../../utils/layout';
import {openBankDetails} from '../../utils/transaction-details';
import {filterChip} from '../../utils/transaction-filters';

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

test('on a phone, the header and search controls are touch targets inside the screen, and a row is one line with its category and tile', async ({
  page,
  bankData,
}) => {
  const {list, coffee} = await phoneList(page, bankData);
  await expect(list.title).toBeVisible();
  await expect(list.totals).toHaveCount(0);
  for (const control of [list.more, list.search.locator('xpath=ancestor::label'), list.filters]) {
    const box = await boxOf(control);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(393);
  }

  await expect(coffee.line).toHaveText('Categorizing…');
  await expect(coffee.categoryMark).toBeHidden();
  const [rowBox, tileBox] = await Promise.all([boxOf(coffee.root), boxOf(coffee.tile)]);
  expect(Math.round(rowBox.height)).toBe(64);
  expect({width: tileBox.width, height: tileBox.height}).toEqual({width: 39, height: 39});
  await expectNoHorizontalOverflow(page);
});

for (const {width, at, text} of [
  {width: 250, at: atUsualText, text: 'usual'},
  {width: 320, at: atLargeText, text: '150%'},
])
  test(`at ${text} text and ${width}px, nothing on Transactions scrolls sideways, and the count keeps its distance from the search field`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await bankData({accounts: [{transactions: history()}]});
    await page.goto('/transactions?search=shop');
    const {rows, search, summary} = transactionList(page);
    await expect(rows.first()).toBeVisible();
    await expect(summary).toBeVisible();
    await at(page, async () => {
      await expectNoHorizontalOverflow(page);
      const field = await boxOf(search.locator('xpath=ancestor::label'));
      const words = await summary.evaluate((line) => {
        const text = document.createRange();
        text.selectNodeContents(line);
        return text.getBoundingClientRect().top;
      });
      expect(words - (field.y + field.height)).toBeGreaterThanOrEqual(10);
    });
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

test('on a phone, closing a transaction from a later page with Escape or Back lands on its row, in view and focused', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(50);
  await list.loadRows(100);
  const far = transactionRow(page, 'Example Shop 65').open;
  const details = transactionDetails(page);
  for (const close of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
    await far.click();
    await expect(details.heading('Example Shop 65')).toBeVisible();
    await animationsSettled(details.root);
    await close();
    await expect(details.root).toBeHidden();
    await expect(far).toBeFocused();
    await expect(far).toBeInViewport({ratio: 1});
  }
});

test('on a phone, the order sheet has 44px options, and Largest out first dates each row, without a year only while the chosen dates lie within this one', async ({
  page,
  bankData,
}) => {
  const {coffee} = await phoneList(page, bankData);
  const sort = sortMenu(page);
  await sort.open();
  await animationsSettled(sort.root);
  for (const option of await sort.orders.all())
    expect((await boxOf(option)).height).toBeGreaterThanOrEqual(44);
  await expect(sort.picked).toHaveText('Newest first');
  await sort.order('Largest out first').click();
  await expect(sort.root).toBeHidden();
  expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
    by: 'amount',
    order: 'ASC',
  });
  await expect(filterChip(page, 'Largest out first')).toBeVisible();
  await expect(page.getByRole('region', {name: /August/})).toHaveCount(0);
  await expect(coffee.line).toHaveText('Categorizing…');
  await expect(coffee.open).toHaveText(/^24 Aug 2026Coffee shop, 24 Aug 2026Categorizing…/);

  await filterPanel(page).open('Dates');
  await filterPanel(page).choice('This year').click();
  await filterPanel(page).close();
  await expect(coffee.open).toHaveText(/^24 AugCoffee shop, 24 AugCategorizing…/);

  await page.clock.setFixedTime(NEXT_YEAR);
  await page.reload();
  await expect(filterChip(page, '1 Jan 2026 – 1 Oct 2026')).toBeVisible();
  await expect(coffee.open).toHaveText(/^24 Aug 2026Coffee shop/);
  await expectNoHorizontalOverflow(page);
});

async function chooseOrder(
  page: Page,
  current: string,
  next: string,
  expectedSort: {by: string; order: string},
) {
  const response = page.waitForResponse((reply) => {
    const url = new URL(reply.url());
    return (
      url.pathname.endsWith('/bank-transactions') &&
      url.searchParams.get('sort[by]') === expectedSort.by &&
      url.searchParams.get('sort[order]') === expectedSort.order
    );
  });
  const sort = sortMenu(page);
  await sort.more.click();
  await expect(sort.item).toHaveAccessibleName(`Sort by ${current}`);
  await sort.item.click();
  await expect(sort.heading).toBeFocused();
  await expect(sort.picked).toHaveText(current);
  await sort.order(next).click();
  await expect(sort.root).toBeHidden();
  await expect(sort.more).toBeFocused();
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const [first] = ((await reply.json()) as BankTransactionsResponse).transactions;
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
    await expect(list.filters).toHaveText('Filters');
    await expect(list.filters).not.toHaveAttribute('data-active');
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
      'Mon 17 Aug',
      'Tue 18 Aug',
      'Wed 19 Aug',
      'Mon 24 Aug',
    ]);
  });

  test('orders newest first again, with no order left in the address', async ({page}) => {
    await page.goto(sorted('date', 'ASC'));
    const list = transactionList(page);
    await expect(list.dayHeadings.first()).toHaveText('Mon 17 Aug');

    await chooseOrder(page, 'Oldest first', 'Newest first', {by: 'date', order: 'DESC'});
    expect(new URL(page.url()).searchParams.has('sort')).toBe(false);
    await expect(list.dayHeadings.first()).toHaveText('Mon 24 Aug');
  });

  test('an order the list does not offer, given in the address, lists newest first in day groups', async ({
    page,
  }) => {
    await page.goto(sorted('category', 'ASC'));
    await expect(transactionList(page).dayHeadings.first()).toHaveText('Mon 24 Aug');
    await expect(transactionList(page).chips).toHaveCount(0);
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
  const sort = sortMenu(page);
  await sort.open();
  await sort.order('Largest in first').click();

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

const clippedAmounts = async (page: Page) => {
  const clipped: string[] = [];
  for (const row of await transactionList(page).rows.all()) {
    const {amount, root} = rowParts(row);
    const [text, amountBox, rowBox, cut] = await Promise.all([
      amount.textContent(),
      boxOf(amount),
      boxOf(root),
      amount.evaluate((element) => element.scrollWidth > element.clientWidth + 1),
    ]);
    if (
      cut ||
      amountBox.x + amountBox.width > rowBox.x + rowBox.width + 1 ||
      amountBox.x < rowBox.x
    )
      clipped.push(text ?? '');
  }
  return clipped;
};

const rowsOffTheirList = (page: Page) =>
  transactionList(page).rows.evaluateAll((elements) =>
    elements.flatMap((row) => {
      const button = row.getBoundingClientRect();
      const list = row.closest('ul')!;
      const edges = list.getBoundingClientRect();
      return Math.abs(button.left - edges.left) > 0.5 || Math.abs(edges.right - button.right) > 0.5
        ? [row.textContent]
        : [];
    }),
  );

const textOutside = (row: Locator) =>
  row.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const outside: string[] = [];
    const above: DOMRect[] = [];
    while (walker.nextNode()) {
      const text = document.createRange();
      text.selectNodeContents(walker.currentNode);
      for (const line of text.getClientRects()) {
        const covered = above.some(
          (one) =>
            line.left < one.right - 1 &&
            one.left < line.right - 1 &&
            line.top < one.bottom - 1 &&
            one.top < line.bottom - 1,
        );
        if (covered || line.left < edge.left - 1 || line.right > edge.right + 1)
          outside.push(walker.currentNode.textContent!);
      }
      above.push(...text.getClientRects());
    }
    return outside;
  });

const outsideDetails = (page: Page) =>
  transactionDetails(page).root.evaluate((element) => {
    const edge = element.getBoundingClientRect().right;
    return [...element.querySelectorAll('*')]
      .filter((node) => node.childElementCount === 0 && node.textContent)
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
    await expect(list.totalsCount).toHaveText(viewport.width >= 1000 ? ['1,284 transactions'] : []);
    await expect(expense.root).toContainText('-€12,345,678.90');
    await expect(refund.root).toContainText('-CHF 12,345,678.90');
    expect(await rowsOffTheirList(page)).toEqual([]);
    await expect(remainder.root).toContainText('€0.00');
    await expect(remainder.root).not.toContainText('-€0.00');
    await expect(rowParts(pending).pending).toHaveCount(1);
    await expect(expense.pending).toHaveCount(0);
    expect(await clippedAmounts(page)).toEqual([]);
    await expectNoHorizontalOverflow(page);
    for (const row of [expense, refund]) {
      await row.open.click();
      await expect(details.amount).toBeVisible();
      await animationsSettled(details.root);
      const [detailsBox, amountBox] = await Promise.all([
        boxOf(details.root),
        boxOf(details.amount),
      ]);
      expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(
        detailsBox.x + detailsBox.width - 16,
      );
      expect(await outsideDetails(page), `${viewport.width}px`).toEqual([]);
      await details.close.click();
    }
  }
  const phoneRow = await boxOf(list.rows.first());
  expect(phoneRow.x).toBeGreaterThan(0);
  expect(phoneRow.x).toBeCloseTo(320 - phoneRow.x - phoneRow.width, 1);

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

const placesOfSigns = (row: Locator, category: string) =>
  row.evaluate((root, category) => {
    const isShown = (element: Element) => element.getClientRects().length > 0;
    const word = [...root.querySelectorAll('span')].find(
      (span) => span.childElementCount === 0 && span.textContent === category && isShown(span),
    )!;
    const clock = root.querySelector('[data-sign=pending]')?.getBoundingClientRect();
    const name = root.querySelector('[data-title-text]')!.getBoundingClientRect();
    const amount = root.querySelector('.figure')!.getBoundingClientRect();
    const {top, left} = root.getBoundingClientRect();
    const at = word.getBoundingClientRect();
    return {
      row: {
        height: root.getBoundingClientRect().height,
        categoryTop: at.top - top,
        categoryLeft: at.left - left,
        isCategoryWhole: word.scrollWidth <= word.clientWidth,
      },
      clock: clock && {
        isRightAfterTheName: clock.left >= name.right && clock.left - name.right < 12,
        isOnItsLine: clock.top >= name.top - 2 && clock.bottom <= name.bottom + 2,
        isClearOfTheAmount:
          clock.right <= amount.left ||
          clock.top >= amount.bottom - 1 ||
          clock.bottom <= amount.top + 1,
        isNameReadable: name.width >= 24,
      },
    };
  }, category);

test('a payment with a note, nine tags, a long name and a second amount that is pending and recurring keeps the height and the category of a payment without any', async ({
  page,
  bankData,
}) => {
  test.setTimeout(60_000);
  const payment = (name: string, extra: Partial<TestBankTransactionInput>) => ({
    amount: '-1234567',
    currency: 'HUF',
    bookingDate: '2026-08-22',
    transactionDate: '2026-08-22',
    description: `${name} ${LONG_REFERENCE}`,
    category: 'GROCERIES' as const,
    categoryStatus: 'COMPLETED' as const,
    ...extra,
  });
  await bankData({
    accounts: ['Example Household Account', 'Example Savings Account'].map((alias, index) => ({
      alias,
      transactions: index
        ? [payment('Example Plain', {})]
        : [
            payment('Example Signed', {
              bookingDate: null,
              pending: true,
              note: 'Split with the neighbours',
              tags: Array.from({length: 9}, (_, tag) => ({
                name: `Example tag number ${tag + 1}`,
                color: TAG_COLORS[tag % TAG_COLORS.length],
              })),
            }),
          ],
    })),
  });
  await worstCaseReply(page, '**/bank-transactions?**', async (route) => {
    const response = await route.fetch();
    const reply = (await response.json()) as BankTransactionsResponse;
    const transactions = reply.transactions.map((transaction) => ({
      ...transaction,
      recurring: transaction.note !== null,
    }));
    await fulfillJson<BankTransactionsResponse>(route, {...reply, transactions}, response);
  });
  for (const width of [1440, 1000, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    for (const path of ['/transactions', '/transactions?search=Example']) {
      await page.goto(path);
      const {rows} = transactionList(page);
      await expect(rows).toHaveCount(2);
      const signed = rows.filter({hasText: 'Example Signed'});
      const plain = rows.filter({hasText: 'Example Plain'});
      await expect(rowParts(signed).open).toHaveAccessibleName(
        /, pending, recurring payment, note: Split with the neighbours, tagged Example tag number 1, .*Example tag number 9 Groceries /,
      );
      for (const at of [atUsualText, atLargeText])
        await at(page, async () => {
          const expected = (await placesOfSigns(plain, 'Groceries')).row;
          expect(await placesOfSigns(signed, 'Groceries'), `${path} at ${width}px`).toEqual({
            row: {
              ...expected,
              height: expect.closeTo(expected.height, 0),
              categoryTop: expect.closeTo(expected.categoryTop, 0),
              categoryLeft: expect.closeTo(expected.categoryLeft, 0),
            },
            clock: {
              isRightAfterTheName: true,
              isOnItsLine: true,
              isClearOfTheAmount: true,
              isNameReadable: true,
            },
          });
          await expectNoHorizontalOverflow(page);
        });
    }
  }
});

for (const width of [390, 320])
  test(`at 150% text on a ${width} px phone, a worst-case transaction keeps its amount, properties and bank details inside the sheet`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({
      bankName: 'ExampleInternationalCooperativeBankNameWithoutAnySpaces',
      accounts: [
        {
          alias: 'ExampleUnbreakableTravelAccountNameWithoutAnySpacesAtAll',
          transactions: [
            {
              amount: '-12345678.90',
              bookingDate: '2026-08-24',
              description: LONG_REFERENCE,
              note: 'ExampleUnbreakableNoteWithoutAnySpacesAtAllThatGoesOnAndOn',
              tags: [{name: 'ExampleUnbreakableTagWithoutSpaces', color: 'blue'}],
              category: 'HOUSING_AND_UTILITIES',
              categoryStatus: 'COMPLETED',
              referenceNumber: 'EXAMPLEREFERENCE2026000123456789012345678901234567890',
            },
          ],
        },
      ],
    });
    await page.setViewportSize({width, height: 852});
    await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
    const details = transactionDetails(page);
    await expect(details.amount).toHaveText('-€12,345,678.90');
    await animationsSettled(details.root);
    await openBankDetails(page);
    await atLargeText(page, async () => {
      expect(await outsideDetails(page)).toEqual([]);
      expect(await details.amount.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      for (const property of [details.category, details.tags, details.note, details.inTotals]) {
        const [label, value] = await property.locator('> span').all();
        const [row, labelBox, valueBox] = await Promise.all([
          boxOf(property),
          boxOf(label),
          boxOf(value),
        ]);
        const besideOrUnder = Math.max(
          valueBox.x - (labelBox.x + labelBox.width),
          valueBox.y - (labelBox.y + labelBox.height),
        );
        expect(besideOrUnder).toBeGreaterThanOrEqual(0);
        expect(valueBox.x + valueBox.width).toBeLessThanOrEqual(row.x + row.width);
        expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await expectNoHorizontalOverflow(page);
    });
  });

for (const {width, at, text} of [
  {width: 250, at: atUsualText, text: 'usual'},
  {width: 275, at: atUsualText, text: 'usual'},
  {width: 320, at: atLargeText, text: '150%'},
])
  test(`at ${text} text and ${width} px, every value in the details lies whole inside its row, whatever the category`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const row = {
      amount: '-42.50',
      bookingDate: '2026-08-24',
      categoryStatus: 'COMPLETED' as const,
      note: 'Example note that is longer than the line it has',
      tags: [
        {name: 'ExampleLongTagName', color: 'blue' as const},
        {name: 'Holiday in the summer', color: 'teal' as const},
      ],
    };
    const {bankAccounts} = await bankData({
      accounts: [
        {
          name: 'Example Household Account',
          transactions: (
            ['ENTERTAINMENT', 'TRANSPORTATION', 'HOUSING_AND_UTILITIES', 'HEALTH'] as const
          ).map((category) => ({...row, category, description: `Example ${category}`})),
        },
      ],
    });
    await page.setViewportSize({width, height: 852});
    const details = transactionDetails(page);
    for (const id of bankAccounts[0].transactionIds) {
      await page.goto(`/transactions?transactionId=${id}`);
      await expect(details.category).toBeVisible();
      await animationsSettled(details.root);
      await openBankDetails(page);
      await at(page, async () => {
        expect(await outsideDetails(page)).toEqual([]);
        for (const property of [details.category, details.tags, details.note, details.inTotals])
          expect(await textOutside(property)).toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
    }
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
  await expect(page.getByRole('complementary')).toHaveCount(0);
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

    const {title, search, more} = transactionList(page);
    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    await expect(title).toBeVisible();
    await expect(more).toBeVisible();
    await expect(search).toHaveCount(0);
    await expect(
      page.getByText('Import a statement file from your bank and its transactions appear here.'),
    ).toBeVisible();
    await expect(page.getByText(/sync/)).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('button', {name: 'Connect a bank'}),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('main').getByRole('button', {name: 'Import a file'}).click();
    await expect(
      addDataPage(page).root.getByRole('heading', {name: 'Find your bank'}),
    ).toBeVisible();
  });
});
