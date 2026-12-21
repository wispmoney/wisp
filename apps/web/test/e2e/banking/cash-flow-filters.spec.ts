import type {Page} from '@playwright/test';
import type {
  BankTransactionCategorizationSource,
  BankTransactionCategory,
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
import {holdRequests} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';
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
const chipPanel = (page: Page) =>
  page.getByRole('dialog').filter({hasNot: page.getByRole('searchbox', {name: 'Search filters'})});

test.beforeEach(async ({page, bankData}) => addMonth(page, bankData));

for (const [value, label, titles] of [
  ['SPENDING', 'Spending', SPENDING],
  ['INCOME', 'Income', ['Example Employer']],
  ['INTERNAL', 'Internal movements', [...OWN_TRANSFER, ...EXCHANGE]],
  ['CURRENCY_EXCHANGE', 'Currency exchange', EXCHANGE],
  ['OWN_TRANSFER', 'Own transfer', OWN_TRANSFER],
] as const) {
  test(`cash flow ${label} is selectable and lists the rows it covers`, async ({page}) => {
    await page.goto('/transactions');
    await expect(transactionList(page).rows).toHaveCount(11);
    await filterPanel(page).open('Cash flow');
    await page.getByRole('option', {name: label, exact: true}).click();
    await expect.poll(() => cashFlows(page)).toEqual([value]);
    await page.keyboard.press('Escape');
    await expect(filterChip(page, label)).toBeVisible();
    await expectRows(page, [...titles]);
  });
}

test('mobile pickers share combined drills, preserve category status and clear all', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const params = new URLSearchParams({
    cashFlows: JSON.stringify(['SPENDING', 'INCOME']),
    baseAmount: 'MISSING',
    categoryStatuses: JSON.stringify(['FAILED']),
  });
  await page.goto(`/transactions?${params}`);
  await expect(
    page.getByRole('button', {name: 'Remove filter: Categorization failed'}),
  ).toBeVisible();
  const drawer = await filterPanel(page).open('Cash flow');
  for (const label of ['Spending', 'Income']) {
    await expect(
      drawer.getByRole('option', {name: label, exact: true}),
    ).toHaveAccessibleDescription('Selected');
  }
  await drawer.getByRole('option', {name: 'Internal movements', exact: true}).click();
  await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'INCOME', 'INTERNAL']);
  expect(new URL(page.url()).searchParams.get('baseAmount')).toBe('MISSING');
  expect(JSON.parse(new URL(page.url()).searchParams.get('categoryStatuses')!)).toEqual(['FAILED']);
  await filterPanel(page).close();
  await page.getByRole('button', {name: 'Clear', exact: true}).click();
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
  await expect(
    page.getByRole('button', {name: 'Remove filter: Income', exact: true}),
  ).toBeVisible();

  await page.getByRole('button', {name: 'Remove filter: Not in EUR totals', exact: true}).click();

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

test.describe('filters set from a panel and from the search box', () => {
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

  test('a cash flow picked in its panel asks the API for its rows, and Reset in the panel clears it', async ({
    page,
  }) => {
    await page.goto('/transactions');
    await filterPanel(page).open('Cash flow');
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes('filter%5BcashFlows%5D%5B%5D=SPENDING') &&
        !response.url().includes('/totals'),
    );
    await page.getByRole('option', {name: 'Spending', exact: true}).click();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);
    const list = (await response.json()) as BankTransactionsResponse;
    const expected = await page.request.get(
      `${API_URL}/bank-transactions?filter[cashFlows][]=SPENDING&sort[by]=date&sort[order]=DESC&pagination[pageIndex]=0&pagination[pageSize]=50`,
    );
    expect(expected.ok()).toBe(true);
    expect(list).toEqual(await expected.json());
    expect(list.total).toBe(SPENDING.length);
    await expect(page).toHaveURL(/cashFlows/);
    await expectListed(page, list);
    expect(cashFlows(page)).toEqual(['SPENDING']);
    await expect(
      page.getByRole('option', {name: 'Spending', exact: true}),
    ).toHaveAccessibleDescription('Selected');
    await page.getByRole('button', {name: 'Reset Cash flow', exact: true}).click();
    await expect(page).not.toHaveURL(/cashFlows/);
    await page.getByRole('option', {name: 'Spending', exact: true}).click();
    await expect(transactionList(page).chips).toHaveText(['Spending']);
  });

  test('an Amount bound set in its panel narrows the list, and its chip opens the panel to change it', async ({
    page,
  }) => {
    await page.goto(SPENDING_URL);
    const chips = transactionList(page).chips;
    const rows = transactionList(page).rows;
    await expect(rows).toHaveCount(SPENDING.length);

    const amountPanel = await filterPanel(page).open('Amount');
    const fromTen = filteredListResponse(page, {
      'filter[amount][min]': '10',
      'filter[cashFlows][]': 'SPENDING',
    });
    await amountPanel.getByRole('textbox', {name: 'At least'}).fill('10');
    const atLeastTen = (await (await fromTen).json()) as BankTransactionsResponse;
    expect(atLeastTen.total).toBe(4);
    expect(absoluteAmounts(atLeastTen).every((size) => size >= 10)).toBe(true);
    await filterPanel(page).close();
    await expect(chips).toHaveText(['At least €10', 'Spending']);
    await expectListed(page, atLeastTen);

    await page.getByRole('button', {name: 'Change filter: At least €10', exact: true}).click();
    const changePanel = chipPanel(page);
    const toTwenty = filteredListResponse(page, {
      'filter[amount][min]': '10',
      'filter[amount][max]': '20',
      'filter[cashFlows][]': 'SPENDING',
    });
    await changePanel.getByRole('textbox', {name: 'At most'}).fill('20');
    const tenToTwenty = (await (await toTwenty).json()) as BankTransactionsResponse;
    expect(tenToTwenty.total).toBe(3);
    expect(absoluteAmounts(tenToTwenty).every((size) => size >= 10 && size <= 20)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(changePanel).toBeHidden();
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expectListed(page, tenToTwenty);
  });

  test('a filter found in the search box shows as a chip that changes and removes it', async ({
    page,
  }) => {
    await page.goto(`${SPENDING_URL}&amount=${searchParam({min: 10, max: 20})}`);
    const chips = transactionList(page).chips;
    const rows = transactionList(page).rows;
    const changePanel = chipPanel(page);
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expect(rows).toHaveCount(3);

    await filterPanel(page).trigger.click();
    const menu = filterPanel(page).root;
    await menu.getByRole('searchbox', {name: 'Search filters'}).fill('manu');
    const found = menu.getByRole('list', {name: 'Matching filters'}).getByRole('button');
    await expect(found).toHaveText(['ManualCategory source']);
    const manual = filteredListResponse(page, {
      'filter[categorySources][]': 'MANUAL',
      'filter[amount][max]': '20',
    });
    await found.click();
    expect((await manual).ok()).toBe(true);
    await expect(found).toHaveAttribute('aria-pressed', 'true');
    await filterPanel(page).close();
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual']);
    await page.getByRole('button', {name: 'Change filter: Manual', exact: true}).click();
    await changePanel.getByRole('option', {name: 'From your history', exact: true}).click();
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual +1']);
    await expect(changePanel).toBeVisible();
    await changePanel.getByRole('option', {name: 'From your history', exact: true}).click();
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual']);
    await page.keyboard.press('Escape');
    await expect(changePanel).toBeHidden();

    await filterChip(page, 'Manual').click();
    await expect(page).not.toHaveURL(/categorySources/);
    await expect(chips).toHaveText(['€10 – €20', 'Spending']);
    await expect(rows).toHaveCount(3);
  });

  test('Clear drops every filter', async ({page}) => {
    await page.goto(
      `${SPENDING_URL}&amount=${searchParam({min: 10, max: 20})}&categorySources=${searchParam(['MANUAL'])}`,
    );
    const chips = transactionList(page).chips;
    await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual']);
    await page.getByRole('button', {name: 'Clear', exact: true}).click();
    await expect(chips).toHaveCount(0);
    await expect(page).not.toHaveURL(/cashFlows|amount|categorySources/);
  });
});

test.describe('the filter search box', () => {
  const searchFilters = async (page: Page) => {
    await filterPanel(page).trigger.click();
    const menu = filterPanel(page).root;
    return {
      menu,
      filterSearch: menu.getByRole('searchbox', {name: 'Search filters'}),
      found: menu.getByRole('list', {name: 'Matching filters'}).getByRole('button'),
    };
  };

  test('finds filters by name and opens the one picked', async ({page}) => {
    await page.goto('/transactions');
    const {menu, filterSearch, found} = await searchFilters(page);
    for (const [typed, filter] of [
      ['dat', 'Date'],
      ['merch', 'Merchant'],
      ['amo', 'Amount'],
    ]) {
      await filterSearch.fill(typed);
      await expect(found.first()).toHaveText(filter);
    }
    await found.first().click();
    await expect(menu.getByRole('heading', {name: 'Amount', level: 2})).toBeVisible();
    const toFifty = filteredListResponse(page, {'filter[amount][max]': '50'});
    await menu.getByRole('textbox', {name: 'At most'}).fill('50');
    await page.keyboard.press('Escape');
    expect((await toFifty).ok()).toBe(true);
    await expect(menu).toBeHidden();
    await expect(transactionList(page).chips).toHaveText(['At most €50']);
  });

  test.describe('quick ranges', () => {
    test.use({timezoneId: 'Europe/Amsterdam'});

    test('finds quick amount and date ranges and applies them', async ({page}) => {
      await page.clock.setFixedTime(new Date('2026-11-18T12:00:00+01:00'));
      await page.goto('/transactions');
      const {filterSearch, found} = await searchFilters(page);
      await filterSearch.fill('under');
      await expect(found).toHaveText(['Under €10Amount']);
      const underTen = filteredListResponse(page, {'filter[amount][max]': '9.99'});
      await found.click();
      expect((await underTen).ok()).toBe(true);
      await expect(found).toHaveAttribute('aria-pressed', 'true');
      await filterSearch.fill('this mon');
      await expect(found).toHaveText(['This monthDate']);
      await found.click();
      await expect(page).toHaveURL(/[?&]date=/);
      await expect(found).toHaveAttribute('aria-pressed', 'true');
      await filterSearch.fill('');
      await filterPanel(page).close();
      await expect(transactionList(page).chips).toHaveText(['This month', 'Under €10']);
    });
  });

  test.describe('merchants', () => {
    // Playwright: page.route misses requests a service worker answers.
    test.use({serviceWorkers: 'block'});

    test('says it is searching merchants until they answer, then that none match', async ({
      page,
    }) => {
      await page.goto('/transactions');
      const {menu, filterSearch} = await searchFilters(page);
      const releaseMerchants = await holdRequests(page, /\/merchants\?search=/);
      const searchStatus = menu.getByRole('status');
      try {
        const asked = page.waitForRequest(/\/merchants\?search=zzqx/);
        await filterSearch.fill('zzqx');
        await expect(searchStatus).toHaveText('Searching…');
        await asked;
        await expect(searchStatus).toHaveText('Searching…');
      } finally {
        releaseMerchants();
      }
      await expect(searchStatus).toHaveText('No filters found');
    });

    test('finds a merchant by name', async ({page}) => {
      await page.goto('/transactions');
      const {filterSearch, found} = await searchFilters(page);
      await filterSearch.fill('Example Store');
      await expect(found.filter({hasText: 'Example Store'}).first()).toContainText('Merchant');
    });
  });
});

test('the Amount chip opens a panel that keeps what is typed while the list follows it', async ({
  page,
}) => {
  await page.goto(`/transactions?amount=${searchParam({max: 50})}`);
  const chips = transactionList(page).chips;
  const changePanel = chipPanel(page);
  await expect(chips).toHaveText(['At most €50']);
  await page.getByRole('button', {name: 'Change filter: At most €50', exact: true}).click();
  const atMost = changePanel.getByRole('textbox', {name: 'At most'});
  await atMost.fill('25.50');
  await expect(chips).toHaveText(['At most €25.50']);
  await expect(atMost).toHaveValue('25.50');
  const atLeast = changePanel.getByRole('textbox', {name: 'At least'});
  await atMost.fill('40');
  await changePanel.getByRole('radio', {name: 'Over €100'}).dispatchEvent('click');
  await expect(atMost).toHaveValue('');
  await expect(atLeast).toHaveValue('100.01');
  await expect(chips).toHaveText(['Over €100']);
  await atLeast.fill('');
  await expect(page).not.toHaveURL(/amount/);
  await expect(chips).toHaveText(['Amount']);
  await expect(atLeast).toBeFocused();
  await atMost.fill('30');
  await expect(chips).toHaveText(['At most €30']);
  await atMost.fill('');
  await expect(page).not.toHaveURL(/amount/);
  await expect(changePanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(changePanel).toBeHidden();
  await expect(chips).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`connected internal movements remain editable after opening a category’s transactions at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/insights?period=2026-08');
    await page
      .getByRole('region', {name: 'By category'})
      .getByRole('listitem')
      .first()
      .getByRole('link')
      .click();
    await page.getByRole('link', {name: 'Open in Transactions'}).click();
    await expect(page).toHaveURL(/transactions/);
    const dateParam = new URL(page.url()).searchParams.get('date');
    await filterPanel(page).open('Cash flow');
    const parent = page.getByRole('option', {name: 'Internal movements', exact: true});
    const exchange = page.getByRole('option', {name: 'Currency exchange', exact: true});
    const transfer = page.getByRole('option', {name: 'Own transfer', exact: true});
    await parent.click();
    await expect(exchange).toHaveAccessibleDescription('Selected');
    await expect(transfer).toHaveAccessibleDescription('Selected');
    await expect(parent).toHaveAccessibleDescription('Selected');
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'INTERNAL']);
    await exchange.click();
    await expect(parent).toHaveAccessibleDescription('Partially selected');
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'OWN_TRANSFER']);
    await exchange.click();
    await expect(parent).toHaveAccessibleDescription('Selected');
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING', 'INTERNAL']);
    await filterPanel(page).close();
    await expect(filterChip(page, 'Spending, Internal movements')).toBeVisible();
    await filterPanel(page).open('Cash flow');
    await parent.click();
    await expect(exchange).toHaveAccessibleDescription('Not selected');
    await expect(transfer).toHaveAccessibleDescription('Not selected');
    expect(new URL(page.url()).searchParams.get('date')).toBe(dateParam);
    await expect.poll(() => cashFlows(page)).toEqual(['SPENDING']);
  });
}

for (const width of [1440, 390]) {
  for (const {values, chip, shown, start, clicks} of [
    {
      values: ['INTERNAL'],
      chip: 'Internal movements',
      shown: ['INTERNAL'],
      start: 'Selected',
      clicks: [['Currency exchange', 'Partially selected']],
    },
    {
      values: ['CURRENCY_EXCHANGE', 'OWN_TRANSFER'],
      chip: 'Internal movements',
      shown: ['INTERNAL'],
      start: 'Selected',
      clicks: [['Currency exchange', 'Partially selected']],
    },
    {
      values: ['INTERNAL', 'CURRENCY_EXCHANGE'],
      chip: 'Internal movements',
      shown: ['INTERNAL'],
      start: 'Selected',
      clicks: [['Currency exchange', 'Partially selected']],
    },
    {
      values: ['CURRENCY_EXCHANGE'],
      chip: 'Currency exchange',
      shown: ['CURRENCY_EXCHANGE'],
      start: 'Partially selected',
      clicks: [
        ['Internal movements', 'Selected'],
        ['Currency exchange', 'Partially selected'],
      ],
    },
  ]) {
    test(`internal URL cashFlows ${values.join('+')} can be narrowed to own transfers and cleared at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      const params = new URLSearchParams({
        cashFlows: JSON.stringify(values),
        baseAmount: 'PRESENT',
        categoryStatuses: JSON.stringify(['FAILED']),
      });
      await page.goto(`/transactions?${params}`);
      await expect(filterChip(page, chip)).toBeVisible();
      await filterPanel(page).open('Cash flow');
      const parent = page.getByRole('option', {name: 'Internal movements', exact: true});
      await expect(parent).toHaveAccessibleDescription(start);
      await expect.poll(() => cashFlows(page)).toEqual(shown);
      for (const [option, parentState] of clicks) {
        await page.getByRole('option', {name: option, exact: true}).click();
        await expect(parent).toHaveAccessibleDescription(parentState);
      }
      await expect.poll(() => cashFlows(page)).toEqual(['OWN_TRANSFER']);
      const search = new URL(page.url()).searchParams;
      expect(search.get('baseAmount')).toBe('PRESENT');
      expect(JSON.parse(search.get('categoryStatuses')!)).toEqual(['FAILED']);
      await page.getByRole('option', {name: 'Own transfer', exact: true}).click();
      await expect(parent).toHaveAccessibleDescription('Not selected');
      await expect.poll(() => new URL(page.url()).searchParams.has('cashFlows')).toBe(false);
    });
  }
}

test('a bound that Back drops from the address leaves its field, and stays dropped when the Amount panel closes', async ({
  page,
}) => {
  await page.goto('/transactions');
  const chips = transactionList(page).chips;
  const panel = await filterPanel(page).open('Amount');
  const atLeast = panel.getByRole('textbox', {name: 'At least'});

  await atLeast.fill('50');
  await expect(chips).toHaveText(['At least €50']);
  await page.goBack();
  await expect(page).not.toHaveURL(/amount/);
  await expect(atLeast).toHaveValue('');
  await filterPanel(page).close();
  await expect(chips).toHaveCount(0);
  await expect(page).not.toHaveURL(/amount/);
});

test('the Amount panel shows no error for a number on its way to an amount, one at once for text that can never be one', async ({
  page,
}) => {
  await page.goto('/transactions');
  const chips = transactionList(page).chips;
  const panel = await filterPanel(page).open('Amount');
  const atLeast = panel.getByRole('textbox', {name: 'At least'});
  const atMost = panel.getByRole('textbox', {name: 'At most'});
  const error = panel.getByRole('alert');

  await panel.evaluate((root) => {
    Reflect.set(window, 'amountErrors', 0);
    new MutationObserver(() => {
      if (root.querySelector('[role="alert"]'))
        Reflect.set(window, 'amountErrors', (Reflect.get(window, 'amountErrors') as number) + 1);
    }).observe(root, {childList: true, subtree: true});
  });
  await atLeast.pressSequentially('.5', {delay: 40});
  await expect(chips).toHaveText(['At least €0.50']);
  await atLeast.fill('25.');
  await expect(chips).toHaveText(['At least €25']);
  await atMost.pressSequentially('300', {delay: 40});
  await expect(chips).toHaveText(['€25 – €300']);
  expect(await page.evaluate(() => Reflect.get(window, 'amountErrors') as number)).toBe(0);

  await atMost.fill('300.123');
  await expect(error).toHaveCount(1, {timeout: 100});
  await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
  await atMost.fill('.');
  await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
  await atMost.fill('3');
  await expect(error).toHaveText('The lowest amount is above the highest.');
  await expect(chips).toHaveText(['€25 – €300']);
});
