import type {Page} from '@playwright/test';
import type {
  BankTransactionCategorizationSource,
  BankTransactionCategory,
  BankTransactionTotals,
  BankTransactionsResponse,
  ReportingCurrencyUpdateRequest,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  filterPanel,
  test,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {expectNoHorizontalOverflow, visibleText} from '../../utils/layout';
import {filterChip} from '../../utils/transaction-filters';

const HOLDER = 'Jane Example';
const SAVINGS_IBAN = 'NL91ABNA0417164300';

const payment = (
  amount: string,
  bookingDate: string,
  name: string,
  category: BankTransactionCategory,
  categorySource: BankTransactionCategorizationSource = 'AI',
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  description: name,
  counterpartyName: name,
  category,
  categoryStatus: 'COMPLETED',
  categorySource,
});

const SPENDING = [
  'Example Shop',
  'Example Cafe',
  'Example Market',
  'Example Store',
  'Example Bakery',
  'Example Refund',
];
const OWN_TRANSFER = ['Online banking transfer to Savings', `Payment from ${HOLDER}`];
const EXCHANGE = ['Exchanged to USD', 'Exchanged to USD'];

async function addMonth(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const chosen = await page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency: 'EUR'} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(chosen.status()).toBe(200);
  await bankData({
    accounts: [
      {
        name: HOLDER,
        transactionsFetchedThrough: '2026-08-31',
        transactions: [
          payment('-12.50', '2026-08-24', 'Example Shop', 'GROCERIES'),
          payment('-4.50', '2026-08-23', 'Example Cafe', 'EATING_OUT'),
          payment('-15.00', '2026-08-22', 'Example Market', 'GROCERIES', 'MANUAL'),
          payment('-60.00', '2026-08-21', 'Example Store', 'SHOPPING'),
          payment('-3.00', '2026-08-20', 'Example Bakery', 'EATING_OUT'),
          payment('15.00', '2026-08-19', 'Example Refund', 'REFUND'),
          payment('2000.00', '2026-08-18', 'Example Employer', 'INCOME'),
          {
            amount: '-200.00',
            bookingDate: '2026-08-17',
            description: OWN_TRANSFER[0],
            counterpartyIban: SAVINGS_IBAN,
          },
          {amount: '-80.00', bookingDate: '2026-08-16', description: EXCHANGE[0]},
        ],
      },
      {
        name: HOLDER,
        iban: SAVINGS_IBAN,
        transactions: [{amount: '200.00', bookingDate: '2026-08-17', description: OWN_TRANSFER[1]}],
      },
      {
        name: HOLDER,
        currency: 'USD',
        transactions: [
          {amount: '92.00', bookingDate: '2026-08-16', currency: 'USD', description: EXCHANGE[1]},
        ],
      },
    ],
  });
}

async function expectRows(page: Page, titles: string[]) {
  await expect(transactionList(page).rows).toHaveCount(titles.length);
  for (const title of new Set(titles))
    await expect(transactionRow(page, title).root).toHaveCount(
      titles.filter((each) => each === title).length,
    );
}

const cashFlows = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[];
const pressed = (page: Page, name: string, state: 'true' | 'false' | 'mixed') =>
  expect(filterPanel(page).choice(name)).toHaveAttribute('aria-pressed', state);

test.beforeEach(async ({page, bankData}) => addMonth(page, bankData));

for (const [value, label, titles] of [
  ['SPENDING', 'Spending', SPENDING],
  ['INCOME', 'Income', ['Example Employer']],
  ['INTERNAL', 'Own transfers and exchanges', [...OWN_TRANSFER, ...EXCHANGE]],
  ['CURRENCY_EXCHANGE', 'Currency exchange', EXCHANGE],
  ['OWN_TRANSFER', 'Own transfer', OWN_TRANSFER],
] as const) {
  test(`cash flow ${label} is picked in Type and lists the rows it covers`, async ({page}) => {
    await page.goto('/transactions');
    await expect(transactionList(page).rows).toHaveCount(11);
    const filters = filterPanel(page);
    await filters.open('Type');
    await filters.choice(label).click();
    await pressed(page, label, 'true');
    await expect(filters.show).toHaveText(
      `Show ${titles.length} ${titles.length === 1 ? 'transaction' : 'transactions'}`,
    );
    await filters.close();
    await expect.poll(() => cashFlows(page)).toEqual([value]);
    await expect(filterChip(page, label)).toBeVisible();
    await expectRows(page, [...titles]);
  });
}

test('a list opened from a spending figure keeps its account, dates and rule, and its total matches the figure', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: [
          payment('-30.10', '2026-11-03', 'Example Florist', 'SHOPPING'),
          payment('2400.00', '2026-10-06', 'Example Employer', 'INCOME'),
          payment('-48.00', '2026-10-05', 'Example Hardware', 'HOME_IMPROVEMENT'),
          payment('-12.40', '2026-10-02', 'Example Bakery', 'GROCERIES'),
        ],
      },
      {
        iban: 'DE89370400440532013000',
        transactions: [payment('-99.00', '2026-10-04', 'Example Garage', 'TRANSPORTATION')],
      },
    ],
  });
  const params = new URLSearchParams({
    date: JSON.stringify({from: '2026-10-01', to: '2026-10-31'}),
    bankAccountIds: JSON.stringify([bankAccounts[0].id]),
    cashFlows: JSON.stringify(['SPENDING']),
    baseAmount: 'PRESENT',
  });
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/transactions?${params}`);
  const list = transactionList(page);
  await expect(list.rows).toContainText([/Example Hardware/, /Example Bakery/]);
  await expectRows(page, ['Example Hardware', 'Example Bakery']);
  await expect(list.summary).toHaveText('2 transactions · Spent €60.40');
  await expect.poll(() => visibleText(list.totals)).toContain('Spending €60.40');
  await expect(filterChip(page, '1 Oct 2026 – 31 Oct 2026')).toBeVisible();
  await expect(filterChip(page, 'Spending')).toBeVisible();
  await expect(list.chips).toHaveCount(3);
});

test('on a phone, Type keeps the flows a link set, adds one, keeps the link’s other filters, and Clear all drops them', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const params = new URLSearchParams({
    cashFlows: JSON.stringify(['SPENDING', 'INCOME']),
    baseAmount: 'MISSING',
    categoryStatuses: JSON.stringify(['FAILED']),
  });
  await page.goto(`/transactions?${params}`);
  await expect(filterChip(page, "Couldn't be categorized")).toBeVisible();
  const filters = filterPanel(page);
  await filters.open('Type');
  for (const label of ['Spending', 'Income']) await pressed(page, label, 'true');
  await filters.choice('Own transfers and exchanges').click();
  await filters.close();
  await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'INCOME', 'INTERNAL']);
  expect(new URL(page.url()).searchParams.get('baseAmount')).toBe('MISSING');
  expect(JSON.parse(new URL(page.url()).searchParams.get('categoryStatuses')!)).toEqual(['FAILED']);
  await transactionList(page).clearAll.click();
  await expect.poll(() => new URL(page.url()).searchParams.has('cashFlows')).toBe(false);
  expect(new URL(page.url()).searchParams.has('baseAmount')).toBe(false);
  expect(new URL(page.url()).searchParams.has('categoryStatuses')).toBe(false);
  await expectNoHorizontalOverflow(page);
});

test('a link to the rows a total leaves out lists them under its other filters until its chip is removed', async ({
  page,
}) => {
  const params = new URLSearchParams({
    cashFlows: JSON.stringify(['INCOME']),
    baseAmount: 'MISSING',
  });
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('filter%5BbaseAmount%5D=MISSING') &&
      response.url().includes('filter%5BcashFlows%5D%5B%5D=INCOME'),
  );
  await page.goto(`/transactions?${params}`);
  expect((await responsePromise).ok()).toBe(true);
  await expect(filterChip(page, 'Income')).toBeVisible();

  await filterChip(page, 'Not in EUR totals').click();

  await expect.poll(() => new URL(page.url()).searchParams.has('baseAmount')).toBe(false);
  expect(JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!)).toEqual(['INCOME']);
});

const filteredListResponse = (page: Page, params: Record<string, string>) =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith('/bank-transactions') &&
      Object.entries(params).every(([key, value]) => url.searchParams.getAll(key).includes(value))
    );
  });
const absoluteAmounts = (list: BankTransactionsResponse) =>
  list.transactions.map((row) => Math.abs(Number(row.amountInBaseCurrency)));
const expectListed = async (page: Page, list: BankTransactionsResponse) => {
  const rows = transactionList(page).rows;
  await expect(rows).toHaveCount(list.transactions.length);
  for (const [index, row] of list.transactions.entries())
    await expect(rows.nth(index).getByRole('checkbox')).toHaveAccessibleName(
      `Select ${row.counterpartyName}`,
    );
};
const searchParam = (value: unknown) => encodeURIComponent(JSON.stringify(value));
const SPENDING_URL = `/transactions?cashFlows=${searchParam(['SPENDING'])}`;

test.describe('filters picked in the Filters pop-up', () => {
  test('a link with old page params lists the first page unfiltered and drops the params', async ({
    page,
  }) => {
    const firstPage = page.waitForResponse((response) =>
      response.url().startsWith(`${API_URL}/bank-transactions?`),
    );
    await page.goto('/transactions?pageIndex=2&pageSize=10&view=%22compact%22');
    const first = await firstPage;
    expect(first.ok()).toBe(true);
    expect(first.url()).not.toContain('filter');
    await expect(page).not.toHaveURL(/pageIndex|pageSize/);
  });

  test('a cash flow shows its match count before it applies, asks the API for its rows once shown, and Reset clears it', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const filters = filterPanel(page);
    await filters.open('Type');
    await expect(filters.show).toHaveText('Show 11 transactions');
    const counted = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith('/bank-transactions/totals') &&
        url.searchParams.getAll('filter[cashFlows][]').includes('SPENDING')
      );
    });
    await filters.choice('Spending').click();
    expect(((await (await counted).json()) as BankTransactionTotals).count).toBe(SPENDING.length);
    await expect(filters.show).toHaveText(`Show ${SPENDING.length} transactions`);
    await expect(page).not.toHaveURL(/cashFlows/);

    const responsePromise = filteredListResponse(page, {'filter[cashFlows][]': 'SPENDING'});
    await filters.close();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);
    const list = (await response.json()) as BankTransactionsResponse;
    const expected = await page.request.get(
      `${API_URL}/bank-transactions?filter[cashFlows][]=SPENDING&sort[by]=date&sort[order]=DESC&pagination[pageIndex]=0&pagination[pageSize]=50`,
    );
    expect(expected.ok()).toBe(true);
    expect(list).toEqual(await expected.json());
    expect(list.total).toBe(SPENDING.length);
    await expectListed(page, list);
    expect(cashFlows(page)).toEqual(['SPENDING']);
    await expect(transactionList(page).chips).toHaveText(['Spending']);

    await filters.open('Type');
    await pressed(page, 'Spending', 'true');
    await filters.reset.click();
    await pressed(page, 'Spending', 'false');
    await filters.close();
    await expect(page).not.toHaveURL(/cashFlows/);
    await expect(transactionList(page).rows).toHaveCount(11);
  });

  test('an Amount bound narrows the list, and its chip opens Amount to change it', async ({
    page,
  }) => {
    await page.goto(SPENDING_URL);
    const {chips, rows} = transactionList(page);
    const filters = filterPanel(page);
    await expect(rows).toHaveCount(SPENDING.length);

    await filters.open('Amount');
    await filters.root.getByRole('textbox', {name: 'At least'}).fill('10');
    const fromTen = filteredListResponse(page, {
      'filter[amount][min]': '10',
      'filter[cashFlows][]': 'SPENDING',
    });
    await filters.close();
    const atLeastTen = (await (await fromTen).json()) as BankTransactionsResponse;
    expect(atLeastTen.total).toBe(4);
    expect(absoluteAmounts(atLeastTen).every((size) => size >= 10)).toBe(true);
    await expect(chips).toHaveText(['At least €10', 'Spending']);
    await expectListed(page, atLeastTen);

    await page.getByRole('button', {name: 'At least €10, edit amount', exact: true}).click();
    await expect(filters.heading('Amount')).toBeVisible();
    await expect(filters.back).toHaveCount(0);
    await filters.root.getByRole('textbox', {name: 'At most'}).fill('20');
    const toTwenty = filteredListResponse(page, {
      'filter[amount][min]': '10',
      'filter[amount][max]': '20',
      'filter[cashFlows][]': 'SPENDING',
    });
    await filters.close();
    const tenToTwenty = (await (await toTwenty).json()) as BankTransactionsResponse;
    expect(tenToTwenty.total).toBe(3);
    expect(absoluteAmounts(tenToTwenty).every((size) => size >= 10 && size <= 20)).toBe(true);
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expectListed(page, tenToTwenty);
  });

  test('a category source shows as a chip that changes and removes it, and removing it moves focus to the chip before', async ({
    page,
  }) => {
    await page.goto(`${SPENDING_URL}&amount=${searchParam({min: 10, max: 20})}`);
    const {chips, rows} = transactionList(page);
    const filters = filterPanel(page);
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expect(rows).toHaveCount(3);

    await filters.open('Category source');
    await filters.choice('Chosen by you').click();
    const manual = filteredListResponse(page, {
      'filter[categorySources][]': 'MANUAL',
      'filter[amount][max]': '20',
    });
    await filters.close();
    expect((await manual).ok()).toBe(true);
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Chosen by you']);
    await expect(rows).toHaveCount(1);
    for (const chip of ['Chosen by you, Based on your choices', 'Chosen by you']) {
      await page.getByRole('button', {name: /, edit category source$/}).click();
      await expect(filters.heading('Category source')).toBeVisible();
      await filters.choice('Based on your choices').click();
      await filters.close();
      await expect(filterChip(page, chip)).toBeVisible();
    }

    await filterChip(page, 'Chosen by you').click();
    await expect(page).not.toHaveURL(/categorySources/);
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expect(page.getByRole('button', {name: 'Spending, edit type'})).toBeFocused();
    await expect(rows).toHaveCount(3);
  });

  test('Clear all drops every filter', async ({page}) => {
    await page.goto(
      `${SPENDING_URL}&amount=${searchParam({min: 10, max: 20})}&categorySources=${searchParam(['MANUAL'])}`,
    );
    const {chips, clearAll} = transactionList(page);
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Chosen by you']);
    await clearAll.click();
    await expect(chips).toHaveCount(0);
    await expect(page).not.toHaveURL(/cashFlows|amount|categorySources/);
  });
});

for (const width of [1440, 390]) {
  test(`Type picks every internal movement at once or one kind, after opening a category’s transactions at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/trends?period=2026-08-01');
    await page
      .getByRole('region', {name: 'By category'})
      .getByRole('listitem')
      .first()
      .getByRole('link')
      .click();
    await page.getByRole('link', {name: 'Open in Transactions'}).click();
    await expect(page).toHaveURL(/transactions/);
    const dateParam = new URL(page.url()).searchParams.get('date');
    const filters = filterPanel(page);
    const parent = filters.choice('Own transfers and exchanges');
    const exchange = filters.choice('Currency exchange');
    await filters.open('Type');
    await parent.click();
    for (const name of ['Own transfers and exchanges', 'Currency exchange', 'Own transfer'])
      await pressed(page, name, 'true');
    await exchange.click();
    await pressed(page, 'Own transfers and exchanges', 'mixed');
    await filters.close();
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'OWN_TRANSFER']);

    await filters.open('Type');
    await exchange.click();
    await pressed(page, 'Own transfers and exchanges', 'true');
    await filters.close();
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'INTERNAL']);
    await expect(filterChip(page, 'Spending, Own transfers and exchanges')).toBeVisible();

    await filters.open('Type');
    await parent.click();
    for (const name of ['Own transfers and exchanges', 'Currency exchange', 'Own transfer'])
      await pressed(page, name, 'false');
    await filters.close();
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING']);
    expect(new URL(page.url()).searchParams.get('date')).toBe(dateParam);
  });
}

for (const width of [1440, 390]) {
  for (const {values, chip, start, clicks} of [
    {
      values: ['INTERNAL'],
      chip: 'Own transfers and exchanges',
      start: 'true',
      clicks: [['Currency exchange', 'mixed']],
    },
    {
      values: ['CURRENCY_EXCHANGE', 'OWN_TRANSFER'],
      chip: 'Own transfers and exchanges',
      start: 'true',
      clicks: [['Currency exchange', 'mixed']],
    },
    {
      values: ['INTERNAL', 'CURRENCY_EXCHANGE'],
      chip: 'Own transfers and exchanges',
      start: 'true',
      clicks: [['Currency exchange', 'mixed']],
    },
    {
      values: ['CURRENCY_EXCHANGE'],
      chip: 'Currency exchange',
      start: 'mixed',
      clicks: [
        ['Own transfers and exchanges', 'true'],
        ['Currency exchange', 'mixed'],
      ],
    },
  ] as const) {
    test(`internal URL cashFlows ${values.join('+')} can be narrowed to own transfers and cleared at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      const params = new URLSearchParams({
        cashFlows: JSON.stringify(values),
        baseAmount: 'MISSING',
        categoryStatuses: JSON.stringify(['FAILED']),
      });
      await page.goto(`/transactions?${params}`);
      await expect(filterChip(page, chip)).toBeVisible();
      const filters = filterPanel(page);
      await filters.open('Type');
      await pressed(page, 'Own transfers and exchanges', start);
      for (const [option, parentState] of clicks) {
        await filters.choice(option).click();
        await pressed(page, 'Own transfers and exchanges', parentState);
      }
      await filters.close();
      await expect.poll(() => cashFlows(page)).toEqual(['OWN_TRANSFER']);
      const search = new URL(page.url()).searchParams;
      expect(search.get('baseAmount')).toBe('MISSING');
      expect(JSON.parse(search.get('categoryStatuses')!)).toEqual(['FAILED']);

      await filters.open('Type');
      await filters.choice('Own transfer').click();
      await pressed(page, 'Own transfers and exchanges', 'false');
      await filters.close();
      await expect.poll(() => new URL(page.url()).searchParams.has('cashFlows')).toBe(false);
    });
  }
}

test('an applied filter stays through a reload, Back drops it from the address and its field, and Forward brings it back', async ({
  page,
}) => {
  await page.goto('/transactions');
  const {chips} = transactionList(page);
  const filters = filterPanel(page);
  await filters.open('Amount');
  await filters.root.getByRole('textbox', {name: 'At least'}).fill('50');
  await filters.close();
  await expect(chips).toHaveText(['At least €50']);

  await page.reload();
  await expect(chips).toHaveText(['At least €50']);
  await page.goBack();
  await expect(page).not.toHaveURL(/amount/);
  await expect(chips).toHaveCount(0);
  await filters.open('Amount');
  await expect(filters.root.getByRole('textbox', {name: 'At least'})).toHaveValue('');
  await filters.close();
  await expect(page).not.toHaveURL(/amount/);
  await page.goForward();
  await expect(chips).toHaveText(['At least €50']);
});

test('Amount shows no error for a number on its way to an amount, one at once for text that can never be one, and applies only a whole range', async ({
  page,
}) => {
  await page.goto('/transactions');
  const {chips} = transactionList(page);
  const filters = filterPanel(page);
  const panel = await filters.open('Amount');
  const atLeast = panel.getByRole('textbox', {name: 'At least'});
  const atMost = panel.getByRole('textbox', {name: 'At most'});
  const error = panel.getByText(/^(Enter an amount|The lowest amount)/);

  await panel.evaluate((root) => {
    Reflect.set(window, 'amountErrors', 0);
    new MutationObserver(() => {
      if (/Enter an amount|The lowest amount/.test(root.textContent))
        Reflect.set(window, 'amountErrors', (Reflect.get(window, 'amountErrors') as number) + 1);
    }).observe(root, {childList: true, subtree: true, characterData: true});
  });
  await atLeast.pressSequentially('.5', {delay: 40});
  await atLeast.fill('25.');
  await atMost.pressSequentially('300', {delay: 40});
  await expect(filters.show).toHaveText(/^Show [\d,]+ transactions?$/);
  await expect(filters.show).toBeEnabled();
  expect(await page.evaluate(() => Reflect.get(window, 'amountErrors') as number)).toBe(0);

  await atMost.fill('300.123');
  await expect(error).toHaveCount(1, {timeout: 100});
  await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
  await expect(filters.show).toBeDisabled();
  await atMost.fill('.');
  await expect(error).toHaveCount(0);
  await expect(filters.show).toBeDisabled();
  await atMost.fill('3');
  await expect(atMost).toHaveAccessibleDescription('The lowest amount is above the highest.');
  await expect(panel.getByRole('alert').filter({hasText: /./})).toHaveText(
    'The lowest amount is above the highest.',
  );
  await expect(filters.show).toBeDisabled();
  await atMost.fill('300');
  await filters.close();
  await expect(chips).toHaveText(['€25 – €300']);
});

test('Amount finds one exact amount in its Exact tab', async ({page}) => {
  await page.goto(`/transactions?amount=${searchParam({min: 25, max: 300})}`);
  const filters = filterPanel(page);
  await page.getByRole('button', {name: '€25 – €300, edit amount'}).click();
  await expect(filters.heading('Amount')).toBeVisible();
  await filters.root.getByRole('tab', {name: 'Exact'}).click();
  await filters.root
    .getByRole('tabpanel', {name: 'Exact'})
    .getByRole('textbox', {name: 'Amount'})
    .fill('4.50');
  await filters.close();
  await expect(transactionList(page).chips).toHaveText(['€4.50']);
  expect(JSON.parse(new URL(page.url()).searchParams.get('amount')!)).toEqual({
    min: '4.5',
    max: '4.5',
  });
  await expectRows(page, ['Example Cafe']);
});

test('Amount names a typed bound on its row, and Any after Reset, while the list stays as it was until Show', async ({
  page,
}) => {
  await page.goto(`/transactions?amount=${searchParam({max: 50})}`);
  const {chips} = transactionList(page);
  const filters = filterPanel(page);
  await expect(chips).toHaveText(['At most €50']);
  await filters.open('Amount');
  const atMost = filters.root.getByRole('textbox', {name: 'At most'});
  await atMost.fill('25.50');
  await expect(filters.show).toBeEnabled();
  await expect(page.locator('[data-filter-chip]')).toHaveText(['At most €50']);
  await filters.back.click();
  await expect(filters.facet('Amount')).toHaveText('AmountAt most €25.50');
  await filters.open('Amount');
  await expect(atMost).toHaveValue('25.50');
  await filters.close();
  await expect(chips).toHaveText(['At most €25.50']);

  await filters.open('Amount');
  await filters.reset.click();
  await expect(atMost).toHaveValue('');
  await filters.back.click();
  await expect(filters.facet('Amount')).toHaveText('AmountAny');
  await filters.close();
  await expect(page).not.toHaveURL(/amount/);
  await expect(chips).toHaveCount(0);
});

test('a merchant found by name in Merchant lists its transactions, and one that matches none says so', async ({
  page,
}) => {
  await page.goto('/transactions');
  const filters = filterPanel(page);
  await filters.open('Merchant');
  const search = filters.root.getByRole('combobox', {name: 'Find merchant'});
  await search.fill('zzqx');
  await expect(filters.root.getByText('No merchant called "zzqx"')).toBeVisible();
  await search.fill('Example Store');
  await filters.root.getByRole('option', {name: /^Example Store/}).click();
  await filters.close();
  await expectRows(page, ['Example Store']);
  await expect(filterChip(page, 'Example Store')).toBeVisible();
});
