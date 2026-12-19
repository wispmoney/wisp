import type {Page} from '@playwright/test';
import {type BankTransaction} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, expect, test} from '../../fixtures';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {importStatement, importedTransactions} from '../../utils/statement';
import {
  closeTransactionFilters,
  filterChip,
  filtersLayer,
  openTransactionFilter,
} from '../../utils/transaction-filters';

const chips = (page: Page) =>
  page.getByTestId('bank-transaction-filter-chips').locator('[data-filter-chip]');
const choice = (page: Page, name: string) =>
  filtersLayer(page).getByRole('button', {name, exact: true});
const cashFlowsInAddress = (page: Page) =>
  JSON.parse(new URL(page.url()).searchParams.get('cashFlows') ?? '[]') as string[];

type Listed = {total: number; transactions: BankTransaction[]};
const listed = (page: Page, params: Record<string, string>) =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith('/bank-transactions') &&
      Object.entries(params).every(([key, value]) => url.searchParams.getAll(key).includes(value))
    );
  });

test('a list opened from a spending figure keeps its account, dates and rule, and its total matches the figure', async ({
  page,
  freshAccount: _account,
}) => {
  const payments = [
    {name: 'Example Bakery', amount: '-12.40', day: '2026-10-02'},
    {name: 'Example Hardware', amount: '-48.00', day: '2026-10-05'},
    {name: 'Example Employer', amount: '2400.00', day: '2026-10-06'},
    {name: 'Example Florist', amount: '-30.10', day: '2026-11-03'},
  ];
  await importStatement(page, payments);
  const [imported] = await importedTransactions(page);
  await importStatement(
    page,
    [{name: 'Example Garage', amount: '-99.00', day: '2026-10-04'}],
    'DE89370400440532013000',
  );
  const params = new URLSearchParams({
    date: JSON.stringify({from: '2026-10-01', to: '2026-10-31'}),
    bankAccountIds: JSON.stringify([imported.bankAccountId]),
    cashFlows: JSON.stringify(['SPENDING']),
    baseAmount: 'PRESENT',
  });
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto(`/transactions?${params}`);

  const spent = payments.filter(
    ({day, amount}) => day.startsWith('2026-10') && amount.startsWith('-'),
  );
  const rows = page.getByTestId(/^bank-transaction-row-/);
  await expect(rows).toHaveCount(spent.length);
  await expect(rows).toContainText(spent.map(({name}) => name).reverse());
  await expect(page.getByText('Example Garage')).toHaveCount(0);
  const figure = spent.reduce((sum, {amount}) => sum - Number(amount), 0).toFixed(2);
  await expect(page.getByTestId('bank-transactions-summary-strip')).toHaveText(
    `${spent.length} transactions · Spent €${figure}`,
  );
  await expect(page.getByRole('region', {name: 'In this view'})).toContainText(
    new RegExp(`Spending\\s*€${figure.replace('.', '\\.')}`),
  );
  await expect(page.getByRole('button', {name: 'Dates: 1 Oct 2026 – 31 Oct 2026'})).toBeVisible();
  await expect(filterChip(page, 'Spending')).toBeVisible();
  await expect(filterChip(page, 'Included in EUR totals')).toBeVisible();
  await expect(chips(page)).toHaveCount(3);
});

test.describe('on the seeded account', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  for (const [value, label] of [
    ['SPENDING', 'Spending'],
    ['INCOME', 'Income'],
    ['INTERNAL', 'Internal movements'],
    ['CURRENCY_EXCHANGE', 'Currency exchange'],
    ['OWN_TRANSFER', 'Own transfer'],
  ]) {
    test(`cash flow ${label} is picked in Type and lists the real filtered rows`, async ({
      page,
    }) => {
      await page.goto('/transactions');
      await openTransactionFilter(page, 'Type');
      await choice(page, label).click();
      await expect(choice(page, label)).toHaveAttribute('aria-pressed', 'true');
      const responsePromise = page.waitForResponse(
        (response) =>
          response.url().includes(`filter%5BcashFlows%5D%5B%5D=${value}`) &&
          !response.url().includes('/totals') &&
          !response.url().includes('/day-totals'),
      );
      await closeTransactionFilters(page);
      const response = await responsePromise;
      expect(response.ok()).toBe(true);
      const list = (await response.json()) as Listed;
      expect(cashFlowsInAddress(page)).toEqual([value]);
      await expect(filterChip(page, label)).toBeVisible();
      if (list.total === 0) {
        await expect(page.getByRole('heading', {name: 'No matches'})).toBeVisible();
      } else {
        for (const row of list.transactions) {
          await expect(page.getByTestId(`bank-transaction-row-${row.id}`)).toBeVisible();
          if (value === 'SPENDING' || value === 'INCOME') {
            expect(row.financialEventType).not.toBe('CURRENCY_EXCHANGE');
            expect(row.ownTransfer).toBeNull();
          }
          if (value === 'SPENDING') {
            expect(
              row.direction === 'EXPENSE' ||
                (row.direction === 'INCOME' && row.category === 'REFUND'),
            ).toBe(true);
          }
          if (value === 'CURRENCY_EXCHANGE')
            expect(row.financialEventType).toBe('CURRENCY_EXCHANGE');
          if (value === 'OWN_TRANSFER') expect(row.ownTransfer).not.toBeNull();
          if (value === 'INCOME') {
            expect(row.direction).toBe('INCOME');
            expect(row.category).not.toBe('REFUND');
          }
        }
      }
    });
  }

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
    await expect(filterChip(page, 'Categorization failed')).toBeVisible();
    await openTransactionFilter(page, 'Type');
    for (const label of ['Spending', 'Income'])
      await expect(choice(page, label)).toHaveAttribute('aria-pressed', 'true');
    await choice(page, 'Internal movements').click();
    await closeTransactionFilters(page);
    await expect.poll(() => cashFlowsInAddress(page)).toEqual(['SPENDING', 'INCOME', 'INTERNAL']);
    expect(new URL(page.url()).searchParams.get('baseAmount')).toBe('MISSING');
    expect(JSON.parse(new URL(page.url()).searchParams.get('categoryStatuses')!)).toEqual([
      'FAILED',
    ]);
    await page.getByRole('button', {name: 'Clear all', exact: true}).click();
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
    expect(cashFlowsInAddress(page)).toEqual(['INCOME']);
  });

  test('filters picked in the Filters sheet show their match count before they apply, narrow the real list, and show as chips that edit and remove them', async ({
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
    const everything = (await first.json()) as Listed;

    const layer = await openTransactionFilter(page, 'Type');
    const show = layer.getByRole('button', {name: /^Show/});
    await expect(show).toHaveText(`Show ${everything.total} transactions`);
    const spendingCount = page.waitForResponse(
      (response) =>
        response.url().includes('/bank-transactions/totals?') &&
        response.url().includes('filter%5BcashFlows%5D%5B%5D=SPENDING'),
    );
    await choice(page, 'Spending').click();
    const spending = (await (await spendingCount).json()) as {count: number};
    await expect(show).toHaveText(`Show ${spending.count} transactions`);
    await expect(page).not.toHaveURL(/cashFlows/);
    const listedSpending = listed(page, {'filter[cashFlows][]': 'SPENDING'});
    await closeTransactionFilters(page);
    const list = (await (await listedSpending).json()) as Listed;
    const expected = await page.request.get(
      `${API_URL}/bank-transactions?filter[cashFlows][]=SPENDING&sort[by]=date&sort[order]=DESC&pagination[pageIndex]=0&pagination[pageSize]=50`,
    );
    expect(list).toEqual(await expected.json());
    await expect(chips(page)).toHaveText(['Spending']);

    const sizes = (rows: Listed) =>
      rows.transactions.map((row) => Math.abs(Number(row.amountInBaseCurrency)));
    const rows = page.getByTestId(/^bank-transaction-row-/);
    const amount = await openTransactionFilter(page, 'Amount');
    await amount.getByRole('textbox', {name: 'At least'}).fill('10');
    const fromTen = listed(page, {'filter[amount][min]': '10', 'filter[cashFlows][]': 'SPENDING'});
    await closeTransactionFilters(page);
    const atLeastTen = (await (await fromTen).json()) as Listed;
    expect(atLeastTen.total).toBeGreaterThan(0);
    expect(atLeastTen.total).toBeLessThan(list.total);
    expect(sizes(atLeastTen).every((size) => size >= 10)).toBe(true);
    await expect(chips(page)).toHaveText(['At least €10', 'Spending']);
    await expect(rows).toHaveCount(atLeastTen.total);

    await page.getByRole('button', {name: 'Edit amount, At least €10', exact: true}).click();
    await expect(layer.getByRole('heading', {name: 'Amount', level: 2})).toBeVisible();
    await expect(layer.getByRole('button', {name: 'Back', exact: true})).toHaveCount(0);
    await layer.getByRole('textbox', {name: 'At most'}).fill('20');
    const toTwenty = listed(page, {'filter[amount][min]': '10', 'filter[amount][max]': '20'});
    await closeTransactionFilters(page);
    const tenToTwenty = (await (await toTwenty).json()) as Listed;
    expect(tenToTwenty.total).toBeGreaterThan(0);
    expect(tenToTwenty.total).toBeLessThan(atLeastTen.total);
    expect(sizes(tenToTwenty).every((size) => size >= 10 && size <= 20)).toBe(true);
    await expect(chips(page)).toHaveText(['€10 – €20', 'Spending']);
    await expect(rows).toHaveCount(tenToTwenty.total);

    await openTransactionFilter(page, 'Category source');
    await choice(page, 'Manual').click();
    const manual = listed(page, {
      'filter[categorySources][]': 'MANUAL',
      'filter[amount][max]': '20',
    });
    await closeTransactionFilters(page);
    expect((await manual).ok()).toBe(true);
    await expect(chips(page)).toHaveText(['€10 – €20', 'Spending', 'Manual']);

    await filterChip(page, 'Manual').click();
    await expect(page).not.toHaveURL(/categorySources/);
    await expect(chips(page)).toHaveText(['€10 – €20', 'Spending']);
    await expect(page.getByRole('button', {name: 'Edit type, Spending'})).toBeFocused();
    await expect(rows).toHaveCount(tenToTwenty.total);
    await page.getByRole('button', {name: 'Clear all', exact: true}).click();
    await expect(chips(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/cashFlows|amount/);
  });

  test('an applied filter stays through a reload, Back drops it and Forward brings it back', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const panel = await openTransactionFilter(page, 'Amount');
    await panel.getByRole('textbox', {name: 'At least'}).fill('50');
    await closeTransactionFilters(page);
    await expect(chips(page)).toHaveText(['At least €50']);

    await page.reload();
    await expect(chips(page)).toHaveText(['At least €50']);
    await page.goBack();
    await expect(page).not.toHaveURL(/amount/);
    await expect(chips(page)).toHaveCount(0);
    await page.goForward();
    await expect(chips(page)).toHaveText(['At least €50']);
  });

  test('the Amount filter shows no error for a number on its way to an amount, one at once for text that can never be one, and applies only a whole range', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const panel = await openTransactionFilter(page, 'Amount');
    const atLeast = panel.getByRole('textbox', {name: 'At least'});
    const atMost = panel.getByRole('textbox', {name: 'At most'});
    const error = panel.getByText(/^(Enter an amount|The lowest amount)/);
    const show = panel.getByRole('button', {name: /^Show/});

    await atLeast.pressSequentially('.5', {delay: 40});
    await expect(error).toHaveCount(0);
    await atLeast.fill('25.');
    await atMost.pressSequentially('300', {delay: 40});
    await expect(error).toHaveCount(0);

    await atMost.fill('300.123');
    await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
    await expect(show).toBeDisabled();
    await atMost.fill('.');
    await expect(error).toHaveCount(0);
    await expect(show).toBeDisabled();
    await atMost.fill('3');
    await expect(atMost).toHaveAccessibleDescription('The lowest amount is above the highest.');
    await atMost.fill('300');
    await expect(show).toBeEnabled();
    await closeTransactionFilters(page);
    await expect(chips(page)).toHaveText(['€25 – €300']);

    await page.getByRole('button', {name: 'Edit amount, €25 – €300'}).click();
    await panel.getByRole('tab', {name: 'Exact'}).click();
    await panel.getByRole('textbox', {name: 'Amount'}).fill('4.50');
    await closeTransactionFilters(page);
    await expect(chips(page)).toHaveText(['€4.50']);
    expect(JSON.parse(new URL(page.url()).searchParams.get('amount')!)).toEqual({
      min: 4.5,
      max: 4.5,
    });
  });

  for (const mobile of [false, true]) {
    test(`Type picks every internal movement at once or one kind, after opening a category’s transactions (${mobile ? 'phone' : 'desktop'})`, async ({
      page,
    }) => {
      await page.setViewportSize({width: mobile ? 390 : 1440, height: 900});
      await page.goto('/trends?period=2026-08');
      await page
        .getByRole('region', {name: 'By category'})
        .getByRole('listitem')
        .first()
        .getByRole('link')
        .click();
      await page.getByRole('link', {name: 'Open in Transactions'}).click();
      await expect(page).toHaveURL(/transactions/);
      const dateParam = new URL(page.url()).searchParams.get('date');
      await openTransactionFilter(page, 'Type');
      const parent = choice(page, 'Internal movements');
      const exchange = choice(page, 'Currency exchange');
      const transfer = choice(page, 'Own transfer');
      await parent.click();
      await expect(exchange).toHaveAttribute('aria-pressed', 'true');
      await expect(transfer).toHaveAttribute('aria-pressed', 'true');
      await expect(parent).toHaveAttribute('aria-pressed', 'true');
      await exchange.click();
      await expect(parent).toHaveAttribute('aria-pressed', 'mixed');
      await closeTransactionFilters(page);
      await expect.poll(() => cashFlowsInAddress(page)).toEqual(['SPENDING', 'OWN_TRANSFER']);

      await openTransactionFilter(page, 'Type');
      await exchange.click();
      await expect(parent).toHaveAttribute('aria-pressed', 'true');
      await closeTransactionFilters(page);
      await expect.poll(() => cashFlowsInAddress(page)).toEqual(['SPENDING', 'INTERNAL']);
      await expect(filterChip(page, 'Spending, Internal movements')).toBeVisible();

      await openTransactionFilter(page, 'Type');
      await parent.click();
      await expect(exchange).toHaveAttribute('aria-pressed', 'false');
      await expect(transfer).toHaveAttribute('aria-pressed', 'false');
      await closeTransactionFilters(page);
      expect(new URL(page.url()).searchParams.get('date')).toBe(dateParam);
      await expect.poll(() => cashFlowsInAddress(page)).toEqual(['SPENDING']);
    });
  }

  function internalFilterLabel(values: string[]) {
    if (values.includes('INTERNAL') || values.length === 2) return 'Internal movements';
    if (values[0] === 'OWN_TRANSFER') return 'Own transfer';
    return 'Currency exchange';
  }

  for (const mobile of [false, true]) {
    for (const values of [
      ['INTERNAL'],
      ['CURRENCY_EXCHANGE', 'OWN_TRANSFER'],
      ['INTERNAL', 'CURRENCY_EXCHANGE'],
      ['CURRENCY_EXCHANGE'],
    ]) {
      test(`internal movements ${values.join('+')} from a link can be narrowed to own transfers and cleared (${mobile ? 'phone' : 'desktop'})`, async ({
        page,
      }) => {
        await page.setViewportSize({width: mobile ? 390 : 1440, height: 900});
        const params = new URLSearchParams({
          cashFlows: JSON.stringify(values),
          baseAmount: 'PRESENT',
          categoryStatuses: JSON.stringify(['FAILED']),
        });
        await page.goto(`/transactions?${params}`);
        await expect(filterChip(page, internalFilterLabel(values))).toBeVisible();
        await openTransactionFilter(page, 'Type');
        const parent = choice(page, 'Internal movements');
        const both = values.includes('INTERNAL') || values.length === 2;
        await expect(parent).toHaveAttribute('aria-pressed', both ? 'true' : 'mixed');
        if (both) {
          await choice(page, 'Currency exchange').click();
        } else {
          await parent.click();
          await expect(parent).toHaveAttribute('aria-pressed', 'true');
          await choice(page, 'Currency exchange').click();
        }
        await expect(parent).toHaveAttribute('aria-pressed', 'mixed');
        await closeTransactionFilters(page);
        await expect.poll(() => cashFlowsInAddress(page)).toEqual(['OWN_TRANSFER']);
        const search = new URL(page.url()).searchParams;
        expect(search.get('baseAmount')).toBe('PRESENT');
        expect(JSON.parse(search.get('categoryStatuses')!)).toEqual(['FAILED']);

        await openTransactionFilter(page, 'Type');
        await choice(page, 'Own transfer').click();
        await expect(parent).toHaveAttribute('aria-pressed', 'false');
        await closeTransactionFilters(page);
        await expect.poll(() => new URL(page.url()).searchParams.has('cashFlows')).toBe(false);
      });
    }
  }
});
