import type {Page} from '@playwright/test';
import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  rowParts,
  settingsDialog,
  sidebar,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, fulfillError, holdRequests} from '../../utils/api-mocks';
import {recordLayerFromLoad, settledLayerFrames} from '../../utils/layer-frames';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  layoutShifts,
  pageScroller,
  swipeDrawerDown,
  wheelPage,
} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {openBankDetails} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

type Details = ReturnType<typeof transactionDetails>;
type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const NOW = new Date('2026-10-01T12:00:00.000Z');
const COFFEE = 'Coffee shop';
const DAILY_SPENDING: TestBankTransactionInput[] = [
  {
    amount: '-4.50',
    transactionDate: '2026-08-24',
    bookingDate: '2026-08-26',
    description: COFFEE,
    counterpartyName: 'Cafe',
    transactionType: 'CARD_PAYMENT',
    bankTransactionDescription: 'Card payment',
    merchantCategoryCode: '5814',
    balanceAfterAmount: '100.50',
    balanceAfterCurrency: 'EUR',
    instructedAmount: '4.50',
    instructedCurrency: 'USD',
    exchangeRate: '0.9234',
    exchangeRateUnitCurrency: 'USD',
    exchangeRateType: 'SPOT',
    referenceNumber: 'reference-coffee',
    referenceNumberScheme: 'RF',
  },
  {
    amount: '100.00',
    transactionDate: '2026-08-19',
    bookingDate: '2026-08-20',
    description: 'Salary',
    counterpartyName: 'Employer',
    transactionType: 'SALARY',
  },
  {
    amount: '-12.50',
    transactionDate: '2026-08-17',
    bookingDate: '2026-08-18',
    description: 'Provider purchase',
    counterpartyName: 'Shop',
    transactionType: 'CARD_PAYMENT',
  },
  ...Array.from({length: 9}, (_, index) => ({
    amount: '-1.00',
    bookingDate: `2026-08-${String(17 - index).padStart(2, '0')}`,
    description: `Extra transaction ${index + 1}`,
    counterpartyName: 'Provider',
  })),
];

async function createDailySpending(bankData: BankData) {
  const {bankAccounts} = await bankData({
    bankName: 'Example Bank',
    accounts: [{alias: 'Daily spending', transactions: DAILY_SPENDING}],
  });
  return bankAccounts[0].transactionIds[0];
}

const writeCategory = async (page: Page, id: string, category: BankTransactionCategory) =>
  expect(
    (
      await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
        data: {category},
        headers: APP_ORIGIN_HEADERS,
      })
    ).status(),
  ).toBe(200);

test.describe('the transaction list and its details', () => {
  test.use({viewport: {width: 1280, height: 720}});

  let coffeeId: string;

  test.beforeEach(async ({page, bankData}) => {
    coffeeId = await createDailySpending(bankData);
    await page.clock.setFixedTime(NOW);
  });

  test('lists transactions by day beside their count, with a row still being categorized', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const list = transactionList(page);
    const coffee = transactionRow(page, COFFEE);
    await expect(coffee.root).toBeVisible();
    await expect(list.totalsCount).toHaveText('12 transactions');
    const day = list.day('Monday 24 August');
    await expect(day.getByRole('heading', {name: 'Mon 24 Aug', exact: true})).toBeVisible();
    await expect(day.getByRole('listitem')).toContainText([COFFEE]);
    await expect(coffee.line).toHaveText('Categorizing…');
    await expect(coffee.account).toHaveCount(0);
  });

  test('a search that matches nothing says so, and Clear search and filters lists every transaction again', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const list = transactionList(page);
    const coffee = transactionRow(page, COFFEE);
    await expect(coffee.root).toBeVisible();
    const searches = recordQueries(page, /\/bank-transactions$/);
    await list.search.fill('does not exist');
    await expect.poll(() => searches.last()?.get('filter[search]')).toBe('does not exist');
    await expect(page.getByRole('heading', {name: 'No matches', exact: true})).toBeVisible();
    await expect(page.getByText('Try a merchant, note or exact amount.')).toBeVisible();
    await expect(list.totals).toHaveCount(0);

    await page.getByRole('button', {name: 'Clear search and filters'}).click();
    await expect(coffee.root).toBeVisible();
  });

  test('a typed search reaches the address and stays there through a visit to Settings and Back', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const list = transactionList(page);
    await expect(transactionRow(page, COFFEE).root).toBeVisible();
    await page.clock.install({time: NOW});
    await list.search.fill(COFFEE);
    await sidebar(page).settings.click();
    await expect(settingsDialog(page).root).toBeVisible();
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await page.goBack();
    await expect(settingsDialog(page).root).toBeHidden();
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/transactions\?search=Coffee(\+|%20)shop$/);
    await expect(transactionList(page).rows).toHaveCount(1);
    await expect(transactionRow(page, COFFEE).open).toBeEnabled();
  });

  test('opens a searched transaction in its details with its bank details folded, and closing takes it out of the address', async ({
    page,
  }) => {
    await page.goto('/transactions?search=Coffee%20shop');
    const coffee = transactionRow(page, COFFEE);
    await coffee.open.click({position: {x: 8, y: 8}});
    const details = transactionDetails(page);
    await expect(page).toHaveURL(/\/transactions(?:\?.*)?$/);
    expect(new URL(page.url()).searchParams.get('transactionId')).toBe(coffeeId);
    await expect(details.root).toBeVisible();
    await expect(details.heading(COFFEE)).toBeVisible();
    await expect(details.amount).toHaveText('-€4.50');
    await expect(details.facts).toHaveText('24 Aug 2026 · Daily spending');
    await expect(details.category).toContainText('Categorizing…');
    await expect(details.tags).toContainText('Add tag');
    await expect(details.note).toContainText('Add note');
    await expect(details.inTotals).toContainText('Spending');
    await expect(details.bankDetails).toHaveAttribute('aria-expanded', 'false');
    await expect(details.root.getByText('Original description', {exact: true})).toBeHidden();

    await details.close.click();
    await expect(details.root).toBeHidden();
    expect(new URL(page.url()).searchParams.has('transactionId')).toBe(false);
  });

  test("a transaction's bank details show the bank's description, codes, balance, exchange rate and reference", async ({
    page,
  }) => {
    await page.goto(`/transactions?transactionId=${coffeeId}`);
    const details = transactionDetails(page);
    await expect(details.heading(COFFEE)).toBeVisible();
    await openBankDetails(page);
    for (const [label, value] of [
      ['Original description', COFFEE],
      ['Transaction date', '24 Aug 2026'],
      ['Booking date', '26 Aug 2026'],
      ['Other party', 'Cafe'],
      ['Transaction type', 'Card Payment'],
      ['Account', 'Daily spending'],
      ['Merchant category code', '5814'],
      ['Provider classification', 'Card payment'],
      ['Balance after transaction', '100.50 EUR'],
      ['Original amount', '4.50 USD'],
      ['Exchange rate', '1 USD ≈ 0.9234 EUR · SPOT'],
      ['Payment reference', 'reference-coffee · RF'],
    ])
      await expect(details.bankFact(label)).toHaveText(value);
  });
});

test("a transaction's details show its date, and in the bank details only the dates its bank sent", async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-4.50',
            transactionDate: '2026-08-24',
            bookingDate: null,
            pending: true,
            description: 'Example Kiosk',
          },
        ],
      },
    ],
  });
  await importStatements(page.request, [
    statementFile(
      'statement.xml',
      camt053({
        entries: [
          {amount: '-9.10', day: '2026-08-20', valueDateOnly: true, info: 'Example Florist'},
        ],
      }),
    ),
  ]);

  await page.goto('/transactions');
  const details = transactionDetails(page);
  for (const {name, date, sent} of [
    {name: 'Example Kiosk', date: '24 Aug 2026', sent: 'Transaction date'},
    {name: 'Example Florist', date: '20 Aug 2026', sent: 'Value date'},
  ]) {
    await transactionRow(page, name).open.click();
    await expect(details.heading(name)).toBeVisible();
    await expect(details.facts).toContainText(date);
    const fold = await openBankDetails(page);
    await expect(fold.getByRole('term').filter({hasText: / date$/})).toHaveText([sent]);
    await expect(fold.getByRole('definition').filter({hasText: date})).toHaveCount(1);
    await details.close.click();
    await expect(details.root).toBeHidden();
  }
});

test('names each row by its concise payee and keeps the bank’s description in its details', async ({
  page,
  bankData,
}) => {
  const raw = [
    'BEA, Google Pay Synthetic Market,PAS998 NR:TEST01, 01.01.30/10:00 SAMPLE',
    'SEPA iDEAL/Wero IBAN: NL91ABNA0417164300 BIC: ABNANL2A Naam: Synthetic Shop Omschrijving: order-123 Kenmerk: 01-01-2030 10:00',
    'SEPA Overboeking IBAN: GB33BUKB20201555555555 BIC: BUKBGB22 Naam: Synthetic Recipient Kenmerk: NOTPROVIDED',
    'BEA, Synthetic Cafe,PAS997 NR:123456, 02.01.30/11:00 SAMPLE',
    'A long bank description without a provider-specific structure that should use the available counterparty label',
    'GEA, Betaalpas *Synthetic Bank,PAS998 NR:00000001, 03.01.30/12:00 SAMPLE-ATM1, Land: BEL',
    'Transfer note: Google Pay shared dinner reimbursement for September',
  ];
  await bankData({
    accounts: [
      {
        transactions: raw.map((description, index) => ({
          amount: '-5.00',
          bookingDate: `2026-08-2${8 - index}`,
          description,
          ...(index === 4 && {counterpartyName: 'Synthetic Counterparty'}),
        })),
      },
    ],
  });
  await page.goto('/transactions');

  const names = [
    'Synthetic Market',
    'Synthetic Shop',
    'Synthetic Recipient',
    'Synthetic Cafe',
    'Synthetic Counterparty',
    '*Synthetic Bank',
    'Transfer note: Google Pay shared dinner reimbursement for September',
  ];
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(names.length);
  for (const name of names) await expect(transactionRow(page, name).root).toBeVisible();
  for (const description of raw.slice(0, 6))
    await expect(page.getByRole('main')).not.toContainText(description);

  await transactionRow(page, names[0]).open.click();
  const details = transactionDetails(page);
  await expect(details.heading(names[0])).toBeVisible();
  await details.bankDetails.click();
  await expect(details.root.getByText(raw[0], {exact: true})).toBeVisible();
});

test('reopens a transaction from the list and from its shareable address with what the server holds now', async ({
  page,
  bankData,
}) => {
  // WebKit: runs these animations slowly enough to pass the default timeout.
  test.slow();
  const coffeeId = await createDailySpending(bankData);
  await page.setViewportSize({width: 1100, height: 500});
  await page.goto('/transactions');

  const list = transactionList(page);
  const details = transactionDetails(page);
  const scroller = pageScroller(page);
  const lastRow = list.rows.last();
  await expect(list.totalsCount).toHaveText('12 transactions');
  await expect(lastRow).not.toBeInViewport();
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(lastRow).toBeInViewport();
  const rowTop = (await boxOf(lastRow)).y;
  await rowParts(lastRow).open.click();
  await expect(details.root).toBeVisible();
  await animationsSettled(lastRow);
  expect((await boxOf(lastRow)).y).toBeCloseTo(rowTop, 0);
  await wheelPage(lastRow, -100);
  const closeTop = (await boxOf(lastRow)).y;
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await animationsSettled(lastRow);
  expect((await boxOf(lastRow)).y).toBeCloseTo(closeTop, 0);

  const coffee = transactionRow(page, COFFEE);
  await coffee.open.click();
  const sharedUrl = page.url();
  expect(new URL(sharedUrl).searchParams.get('transactionId')).toBe(coffeeId);
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          localStorage.getItem('wisp-offline-cache')?.includes(`["bank-transaction","${id}"]`),
        coffeeId,
      ),
    )
    .toBe(true);

  await writeCategory(page, coffeeId, 'EATING_OUT');
  await page.goto('/transactions');
  await coffee.open.click();
  await expect(details.category).toHaveText('CategoryEating out');

  await writeCategory(page, coffeeId, 'GROCERIES');
  await page.goto(sharedUrl);
  await expect(details.root).toBeVisible();
  await expect(details.category).toHaveText('CategoryGroceries');
  expect(new URL(page.url()).searchParams.get('transactionId')).toBe(coffeeId);
  await scroller.evaluate((element) =>
    element.scrollTo(0, element.scrollHeight - element.clientHeight - 250),
  );
  await animationsSettled(lastRow);
  const rows = await list.rows.all();
  const bottoms = await Promise.all(
    rows.map(async (row) => {
      const box = await boxOf(row);
      return box.y + box.height;
    }),
  );
  const firstInView = rows[bottoms.findIndex((bottom) => bottom > 0)];
  const sharedCloseTop = (await boxOf(firstInView)).y;
  await details.close.click();
  await expect(details.root).toBeHidden();
  await animationsSettled(firstInView);
  expect((await boxOf(firstInView)).y).toBeCloseTo(sharedCloseTop, 0);
});

for (const {viewport, dialogs, close} of [
  {
    viewport: {width: 1440, height: 900},
    dialogs: 0,
    close: (page: Page) => transactionDetails(page).close.click(),
  },
  {
    viewport: {width: 393, height: 852},
    dialogs: 1,
    close: (page: Page) => swipeDrawerDown(page, transactionDetails(page).root),
  },
  {
    viewport: {width: 320, height: 852},
    dialogs: 1,
    close: (page: Page) => swipeDrawerDown(page, transactionDetails(page).root),
  },
]) {
  const openCoffee = async (page: Page, bankData: BankData) => {
    const coffeeId = await createDailySpending(bankData);
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    const coffee = transactionRow(page, COFFEE);
    await coffee.open.click();
    return {coffeeId, coffee, details: transactionDetails(page)};
  };

  test(`at ${viewport.width}px, a transaction’s details open from its row and fit, with its bank details in one column`, async ({
    page,
    bankData,
  }) => {
    const {coffeeId, details} = await openCoffee(page, bankData);
    await expect(details.root).toBeVisible();
    expect(new URL(page.url()).searchParams.get('transactionId')).toBe(coffeeId);
    await expect(details.root.and(page.getByRole('dialog'))).toHaveCount(dialogs);
    await expect(details.heading(COFFEE)).toBeVisible();
    await expect(details.category).toBeVisible();
    await expect(details.facts).toContainText('Daily spending');
    await expect(details.amount).toBeVisible();
    const facts = await openBankDetails(page);
    expect(
      await facts.evaluate(
        (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
      ),
    ).toBe(1);
    await expectNoHorizontalOverflow(page);
    expect((await boxOf(details.root)).width).toBeLessThanOrEqual(viewport.width);
  });

  test(`at ${viewport.width}px, a transaction’s details scroll under a pinned Close button, and close back to the row`, async ({
    page,
    bankData,
  }) => {
    const {coffee, details} = await openCoffee(page, bankData);
    await animationsSettled(details.root);
    await openBankDetails(page);
    const [closeBefore, amountBefore] = await Promise.all([
      boxOf(details.close),
      boxOf(details.amount),
    ]);
    await details.title.hover();
    await page.mouse.wheel(0, 500);
    // Browsers: a first scroll event can come before a wheel's scroll carries the content.
    await expect.poll(async () => (await boxOf(details.amount)).y).toBeLessThan(amountBefore.y);
    expect((await boxOf(details.close)).y).toBeCloseTo(closeBefore.y, 0);

    await close(page);
    await expect(details.root).toBeHidden();
    expect(new URL(page.url()).searchParams.has('transactionId')).toBe(false);
    await expect(coffee.open).toBeFocused();
  });
}

for (const viewport of [
  {width: 390, height: 844},
  {width: 1440, height: 900},
])
  test(`at ${viewport.width}px, a transaction says it is loading in the shape its details take`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize(viewport);
    const coffeeId = await createDailySpending(bankData);
    const release = await holdRequests(page, /\/bank-transactions(\?|\/[^/]+$)/);
    const details = transactionDetails(page);
    const loading = details.root.getByRole('status', {name: 'Loading transaction'});
    try {
      await page.goto(`/transactions?transactionId=${coffeeId}`);
      await expect(loading).toBeVisible();
      await animationsSettled(details.root);
      const expected = await Promise.all(
        [
          details.root,
          loading.locator('span > span').first(),
          loading.locator('> :last-child'),
        ].map(boxOf),
      );
      release();
      await expect(details.amount).toHaveText('-€4.50');
      await expect(details.merchantHistory).toBeVisible();
      await expect(loading).toHaveCount(0);
      const mark = details.title.locator('xpath=preceding-sibling::*[1]/*[1]');
      const arrived = await Promise.all([details.root, mark, details.bankDetails].map(boxOf));
      expect(layoutShifts(expected, arrived)).toEqual([]);
    } finally {
      release();
    }
  });

for (const {step, open, save, message, leave} of [
  {
    step: 'note',
    open: async ({note, noteText}: Details) => {
      await note.click();
      await noteText.fill('Two coffees');
    },
    save: 'Save note',
    message: "Couldn't save the note. Try again.",
    leave: 'Back',
  },
  {
    step: 'tags',
    open: async ({tags, findTag, option, button}: Details) => {
      await tags.click();
      await findTag.fill('Example trip');
      await button('Add "Example trip"').click();
      await expect(option('Example trip')).toHaveAttribute('aria-selected', 'true');
    },
    save: 'Save tags',
    message: "Couldn't save the tags. Choose them again.",
    leave: 'Close',
  },
  {
    step: 'In totals',
    open: ({inTotals}: Details) => inTotals.click(),
    save: /^Left out/,
    message: "Couldn't save how this transaction counts. Try again.",
    leave: 'Close',
  },
])
  test(`a refused ${step} change is reported once when ${leave} was pressed while it saved`, async ({
    page,
    bankData,
  }) => {
    await createDailySpending(bankData);
    await page.goto('/transactions');
    await transactionRow(page, COFFEE).open.click();
    const details = transactionDetails(page);
    await open(details);
    const release = await holdRequests(page, '**/bank-transactions/*/*', {
      when: (request) => ['PATCH', 'PUT'].includes(request.method()),
      then: (route) => fulfillError(route, 500),
    });
    try {
      await details.button(save).click();
      await expect.poll(() => release.held.length).toBe(1);
      await details.button(leave).click();
      await expect(details.button(/^Saving…/)).toHaveCount(0);
    } finally {
      release();
    }
    await expect(toasts(page)).toHaveText(`${message}${COFFEE}`);
  });

for (const setting of ['Left out', 'Own transfer'])
  test(`a note refused after Back is kept for Try again, and ${setting} chosen meanwhile closes on its saved value`, async ({
    page,
    bankData,
  }) => {
    await createDailySpending(bankData);
    await page.goto('/transactions');
    await transactionRow(page, COFFEE).open.click();
    const details = transactionDetails(page);
    await details.note.click();
    await details.noteText.fill('Two coffees');
    const release = await holdRequests(page, '**/bank-transactions/*/note', {
      times: 1,
      then: (route) => fulfillError(route, 500),
    });
    try {
      await details.button('Save note').click();
      await expect.poll(() => release.held.length).toBe(1);
      await details.back.click();
      await details.inTotals.click();
      await details.totalsChoice(setting).click();
      await expect(details.button(/Saving…/)).toBeVisible();
    } finally {
      release();
    }
    await expect(toasts(page)).toHaveText(`Couldn't save the note. Try again.${COFFEE}`);
    await expect(details.step).toHaveText('Transaction');
    await expect(details.inTotals).toHaveText(`In totals${setting}`);
    await details.note.click();
    await expect(details.noteText).toHaveValue('Two coffees');
    await details.button("Couldn't save · Try again").click();
    await expect(details.note).toHaveText('NoteTwo coffees');
  });

for (const {kind, choose, change, isKept} of [
  {
    kind: 'note',
    choose: async ({note, noteText}: Details) => {
      await note.click();
      await noteText.fill('Two coffees');
    },
    change: ({noteText}: Details) => noteText.fill('Three coffees'),
    isKept: async ({note, noteText}: Details) => {
      await note.click();
      await expect(noteText).toHaveValue('Three coffees');
    },
  },
  {
    kind: 'tags',
    choose: async ({tags, option}: Details) => {
      await tags.click();
      await option('Example trip').click();
    },
    change: ({option}: Details) => option('Example work').click(),
    isKept: async ({tags, option}: Details) => {
      await tags.click();
      await expect(option('Example work')).toHaveAttribute('aria-selected', 'true');
    },
  },
])
  test(`a refused save of the ${kind} is Save ${kind} again once they are changed, and Back keeps the change`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactions: [
            {amount: '-4.50', bookingDate: '2026-08-24', description: COFFEE},
            {
              amount: '-9.50',
              bookingDate: '2026-08-23',
              description: 'Example Shop',
              tags: [
                {name: 'Example trip', color: 'blue'},
                {name: 'Example work', color: 'teal'},
              ],
            },
          ],
        },
      ],
    });
    await errorReply(page, `**/bank-transactions/*/${kind}`, {times: 1});
    await page.goto('/transactions');
    await transactionRow(page, COFFEE).open.click();
    const details = transactionDetails(page);
    await choose(details);
    await details.button(`Save ${kind}`).click();
    await expect(details.root.getByRole('alert')).toHaveText(`Couldn't save the ${kind}.`);
    await change(details);
    await expect(details.button(`Save ${kind}`)).toBeEnabled();
    await expect(details.root.getByRole('alert')).toHaveCount(0);
    await details.back.click();
    await isKept(details);
  });

test('a note refused after the window crossed 1000 px while it saved says so on its button', async ({
  page,
  bankData,
}) => {
  await createDailySpending(bankData);
  await page.goto('/transactions');
  await transactionRow(page, COFFEE).open.click();
  const details = transactionDetails(page);
  await details.note.click();
  await details.noteText.fill('Two coffees');
  const release = await holdRequests(page, '**/bank-transactions/*/note', {
    then: (route) => fulfillError(route, 500),
  });
  try {
    await details.button('Save note').click();
    await expect.poll(() => release.held.length).toBe(1);
    await page.setViewportSize({width: 900, height: 900});
    await expect(details.button(/Saving…/)).toBeVisible();
  } finally {
    release();
  }
  await expect(details.button("Couldn't save · Try again")).toBeVisible();
  await expect(details.root.getByRole('alert')).toHaveText("Couldn't save the note.");
  await expect(details.noteText).toHaveValue('Two coffees');
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
});

test('on a phone, the first transaction opened slides up from below with its title focused', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData({accounts: [{transactions: DAILY_SPENDING}]});
  await recordLayerFromLoad(page);
  await page.goto('/transactions');
  const details = transactionDetails(page);
  await transactionRow(page, COFFEE).open.click();
  await expect(details.step).toBeFocused();
  const frames = await settledLayerFrames(page);
  expect(frames[0].top, 'starts below the window').toBeGreaterThanOrEqual(844);
  expect(
    frames.filter(({top}) => top < 844).every(({focused}) => focused),
    'focused while it moves',
  ).toBe(true);
});

for (const [layer, width] of Object.entries({sheet: 390, 'side panel': 1440}))
  test(`a link to a transaction shows its ${layer} in place from the first frame`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    const {bankAccounts} = await bankData({accounts: [{transactions: DAILY_SPENDING}]});
    await recordLayerFromLoad(page);
    await page.goto(`/transactions?transactionId=${bankAccounts[0].transactionIds[0]}`);
    const details = transactionDetails(page);
    await expect(details.step).toBeFocused();
    await expect(details.inTotals).toBeVisible();
    const frames = await settledLayerFrames(page);
    const {y} = await boxOf(details.root);
    expect(Math.max(...frames.map(({top}) => top))).toBeLessThanOrEqual(y + 0.5);
    expect(new Set(frames.map(({opacity}) => opacity))).toEqual(new Set([1]));
  });

for (const width of [320, 390, 1440])
  test(`at ${width}px, a transaction that fails to load says so with its code, and opens on Try again`, async ({
    page,
    bankData,
  }) => {
    const coffeeId = await createDailySpending(bankData);
    let failing = true;
    await errorReply(page, `**/bank-transactions/${coffeeId}`, {when: () => failing});
    await page.setViewportSize({width, height: 844});
    await page.goto(`/transactions?transactionId=${coffeeId}`);
    const details = transactionDetails(page);
    await expect(
      details.root.getByRole('heading', {name: "Couldn't load this transaction"}),
    ).toBeVisible();
    await expect(details.root).toContainText('500');
    await expect(details.close).toBeVisible();
    await atLargeText(page, () => expect(details.button('Try again')).toBeInViewport({ratio: 1}));
    failing = false;
    await details.button('Try again').click();
    await expect(details.heading(COFFEE)).toBeVisible();
  });

test('a shared address of a transaction that no longer exists says so and offers no second try', async ({
  page,
  bankData,
}) => {
  await createDailySpending(bankData);
  await page.goto(`/transactions?transactionId=${randomUUID()}`);
  const details = transactionDetails(page);
  await expect(
    details.root.getByRole('heading', {name: "Couldn't find this transaction"}),
  ).toBeVisible();
  await expect(details.button('Try again')).toHaveCount(0);
  await details.close.click();
  await expect(details.root).toHaveCount(0);
});

test('categorizes a transaction from its details, and the list shows the new category', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {transactions: [{amount: '-10.00', bookingDate: '2026-09-11', description: 'Example Shop'}]},
    ],
  });
  const colour = /--color-category-services/;
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/transactions');
  await expect(sidebar(page).navigation).toBeVisible();

  const row = transactionRow(page, 'Example Shop');
  await expect(row.line).toBeVisible();
  await row.open.click();

  const details = transactionDetails(page);
  await details.category.click();
  await expect(page.getByRole('option')).toHaveText([
    'Cash withdrawal',
    'Eating out',
    'Education',
    'Entertainment',
    'Fees',
    'Gifts and donations',
    'Groceries',
    'Health and fitness',
    'Home improvement',
    'Housing and utilities',
    'Income',
    'Insurance',
    'Loans and debt',
    'Personal care',
    'Refund',
    'Services',
    'Shopping',
    'Taxes and government',
    'Transfer in',
    'Transfer out',
    'Transportation',
    'Travel',
  ]);
  await expect(page.getByRole('option').filter({has: page.locator('svg')})).toHaveCount(22);
  const services = details.option('Services');
  await expect(services.locator('svg').first().locator('..')).toHaveAttribute('style', colour);
  await services.click();
  await details.update.click();

  await expect(details.category).toContainText('Services');
  await expect(details.category.locator('svg.lucide-handshake').locator('..')).toHaveAttribute(
    'style',
    colour,
  );

  await details.close.click();
  await expect(details.root).toBeHidden();
  await expect(row.line).toHaveText('Services');
  await expect(row.categoryMark).toHaveAttribute('style', colour);
  await row.open.click();
  await expect(details.root).toBeVisible();
  await expect(details.category).toHaveText('CategoryServices');
});
