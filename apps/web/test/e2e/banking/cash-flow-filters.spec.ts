import {type BankTransaction} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, expect, test} from '../../fixtures';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {
  closeTransactionFilters,
  filterChip,
  openTransactionFilter,
} from '../../utils/transaction-filters';

test.use({storageState: VERIFIED_USER_AUTH_FILE});

for (const [value, label] of [
  ['SPENDING', 'Spending'],
  ['INCOME', 'Income'],
  ['INTERNAL', 'Internal movements'],
  ['CURRENCY_EXCHANGE', 'Currency exchange'],
  ['OWN_TRANSFER', 'Own transfer'],
]) {
  test(`cash flow ${label} is selectable and renders real filtered results`, async ({page}) => {
    await page.goto('/transactions');
    await openTransactionFilter(page, 'Cash flow');
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`filter%5BcashFlows%5D%5B%5D=${value}`) &&
        !response.url().includes('/totals'),
    );
    await page.getByRole('option', {name: label, exact: true}).click();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);
    const list = (await response.json()) as {total: number; transactions: BankTransaction[]};
    expect(JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[]).toEqual([
      value,
    ]);
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', {name: `Remove filter: ${label}`, exact: true}),
    ).toBeVisible();
    if (list.total === 0) {
      await expect(page.getByRole('heading', {name: 'No matching transactions'})).toBeVisible();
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
        if (value === 'CURRENCY_EXCHANGE') expect(row.financialEventType).toBe('CURRENCY_EXCHANGE');
        if (value === 'OWN_TRANSFER') expect(row.ownTransfer).not.toBeNull();
        if (value === 'INCOME') {
          expect(row.direction).toBe('INCOME');
          expect(row.category).not.toBe('REFUND');
        }
      }
    }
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
  const drawer = await openTransactionFilter(page, 'Cash flow');
  for (const label of ['Spending', 'Income']) {
    await expect(drawer.getByRole('option', {name: label, exact: true})).toHaveAttribute(
      'data-filter-selected',
      'true',
    );
  }
  await drawer.getByRole('option', {name: 'Internal movements', exact: true}).click();
  await expect
    .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
    .toEqual(['SPENDING', 'INCOME', 'INTERNAL']);
  expect(new URL(page.url()).searchParams.get('baseAmount')).toBe('MISSING');
  expect(JSON.parse(new URL(page.url()).searchParams.get('categoryStatuses')!)).toEqual(['FAILED']);
  await closeTransactionFilters(page);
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

test('filters set from a panel and from the search box narrow the real list, show as chips that edit and remove them, and Clear drops them all', async ({
  page,
}) => {
  // Older links carry page keys; the list loads more in place, so they are dropped. Unknown keys are ignored.
  const firstPage = page.waitForResponse((response) =>
    response.url().startsWith(`${API_URL}/bank-transactions?`),
  );
  await page.goto('/transactions?pageIndex=2&pageSize=10&view=%22compact%22');
  const first = await firstPage;
  expect(first.ok()).toBe(true);
  expect(first.url()).not.toContain('filter');
  await expect(page).not.toHaveURL(/pageIndex|pageSize/);
  await openTransactionFilter(page, 'Cash flow');
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('filter%5BcashFlows%5D%5B%5D=SPENDING') &&
      !response.url().includes('/totals'),
  );
  await page.getByRole('option', {name: 'Spending', exact: true}).click();
  const response = await responsePromise;
  expect(response.ok()).toBe(true);
  const list: unknown = await response.json();
  const expected = await page.request.get(
    `${API_URL}/bank-transactions?filter[cashFlows][]=SPENDING&sort[by]=date&sort[order]=DESC&pagination[pageIndex]=0&pagination[pageSize]=50`,
  );
  expect(expected.ok()).toBe(true);
  expect(list).toEqual(await expected.json());
  await expect(page).toHaveURL(/cashFlows/);
  const search = new URL(page.url()).searchParams;
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['SPENDING']);
  await expect(page.getByRole('option', {name: 'Spending', exact: true})).toHaveAttribute(
    'data-filter-selected',
    'true',
  );
  await page.getByRole('button', {name: 'Reset Cash flow', exact: true}).click();
  await expect(page).not.toHaveURL(/cashFlows/);
  await page.getByRole('option', {name: 'Spending', exact: true}).click();
  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  await expect(chips).toHaveText(['Spending']);

  type Listed = {total: number; transactions: BankTransaction[]};
  const listed = (params: Record<string, string>) =>
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith('/bank-transactions') &&
        Object.entries(params).every(([key, value]) => url.searchParams.getAll(key).includes(value))
      );
    });
  const sizes = (list: Listed) =>
    list.transactions.map((row) => Math.abs(Number(row.amountInBaseCurrency)));
  const rows = page.getByTestId(/^bank-transaction-row-/);

  // A lowest amount from its panel: the list holds only spending of that size or more.
  const amountPanel = await openTransactionFilter(page, 'Amount');
  const fromTen = listed({'filter[amount][min]': '10', 'filter[cashFlows][]': 'SPENDING'});
  await amountPanel.getByRole('textbox', {name: 'At least'}).fill('10');
  const atLeastTen = (await (await fromTen).json()) as Listed;
  expect(atLeastTen.total).toBeGreaterThan(0);
  expect(atLeastTen.total).toBeLessThan((list as Listed).total);
  expect(sizes(atLeastTen).every((size) => size >= 10)).toBe(true);
  await closeTransactionFilters(page);
  await expect(chips).toHaveText(['At least €10', 'Spending']);
  await expect(rows).toHaveCount(atLeastTen.total);

  // The chip's value opens that filter's panel; a highest amount narrows the list again.
  await page.getByRole('button', {name: 'Change filter: At least €10', exact: true}).click();
  const chipPanel = page.getByTestId('bank-transaction-filter-panel');
  const toTwenty = listed({'filter[amount][min]': '10', 'filter[amount][max]': '20'});
  await chipPanel.getByRole('textbox', {name: 'At most'}).fill('20');
  const tenToTwenty = (await (await toTwenty).json()) as Listed;
  expect(tenToTwenty.total).toBeGreaterThan(0);
  expect(tenToTwenty.total).toBeLessThan(atLeastTen.total);
  expect(sizes(tenToTwenty).every((size) => size >= 10 && size <= 20)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(chipPanel).toBeHidden();
  await expect(chips).toHaveText(['€10 – €20', 'Spending']);
  await expect(rows).toHaveCount(tenToTwenty.total);

  // A value found from the menu's search box is set without opening its panel.
  await page.getByTestId('bank-transaction-filters-trigger').click();
  const menu = page.getByTestId('bank-transaction-filters');
  await menu.getByRole('searchbox', {name: 'Search filters'}).fill('manu');
  const found = menu.getByTestId('bank-transaction-filters-matches').getByRole('button');
  await expect(found).toHaveText(['ManualCategory source']);
  const manual = listed({'filter[categorySources][]': 'MANUAL', 'filter[amount][max]': '20'});
  await found.click();
  expect((await manual).ok()).toBe(true);
  await expect(found).toHaveAttribute('aria-pressed', 'true');
  await closeTransactionFilters(page);
  await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual']);
  // Another value chosen in a chip's panel changes the chip under the panel, which stays open.
  await page.getByRole('button', {name: 'Change filter: Manual', exact: true}).click();
  await chipPanel.getByRole('option', {name: 'From your history', exact: true}).click();
  await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual +1']);
  await expect(chipPanel).toBeVisible();
  await chipPanel.getByRole('option', {name: 'From your history', exact: true}).click();
  await expect(chips).toHaveText(['€10 – €20', 'Spending', 'Manual']);
  await page.keyboard.press('Escape');
  await expect(chipPanel).toBeHidden();

  // A chip's × removes that filter alone; Clear removes the rest.
  await filterChip(page, 'Manual').click();
  await expect(page).not.toHaveURL(/categorySources/);
  await expect(chips).toHaveText(['€10 – €20', 'Spending']);
  await expect(rows).toHaveCount(tenToTwenty.total);
  await page.getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(chips).toHaveCount(0);
  await expect(page).not.toHaveURL(/cashFlows|amount/);
});

test('the filter search box finds filters, quick ranges and merchants, and the Amount panel keeps what is typed while the list follows it', async ({
  page,
}) => {
  await page.goto('/transactions');
  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  const chipPanel = page.getByTestId('bank-transaction-filter-panel');
  const menu = page.getByTestId('bank-transaction-filters');
  const found = menu.getByTestId('bank-transaction-filters-matches').getByRole('button');
  const listed = (params: Record<string, string>) =>
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith('/bank-transactions') &&
        Object.entries(params).every(([key, value]) => url.searchParams.getAll(key).includes(value))
      );
    });

  // The search box lists a filter by the start of its name, and picking it opens that filter's panel.
  await page.getByTestId('bank-transaction-filters-trigger').click();
  const filterSearch = menu.getByRole('searchbox', {name: 'Search filters'});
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
  // A bound typed just before the menu closes still narrows the list.
  const toFifty = listed({'filter[amount][max]': '50'});
  await menu.getByRole('textbox', {name: 'At most'}).fill('50');
  await page.keyboard.press('Escape');
  expect((await toFifty).ok()).toBe(true);
  await expect(menu).toBeHidden();
  await expect(chips).toHaveText(['At most €50']);
  // The field keeps what is typed in it while the list takes the amount it reads there.
  await page.getByRole('button', {name: 'Change filter: At most €50', exact: true}).click();
  const atMost = chipPanel.getByRole('textbox', {name: 'At most'});
  await atMost.fill('25.50');
  await expect(chips).toHaveText(['At most €25.50']);
  await expect(atMost).toHaveValue('25.50');
  // A quick range chosen inside the typing pause, by a tap that leaves focus in the field as Safari's do, is the
  // range that stays: the fields take it at once.
  const atLeast = chipPanel.getByRole('textbox', {name: 'At least'});
  await atMost.fill('40');
  await chipPanel.getByRole('radio', {name: 'Over €100'}).dispatchEvent('click');
  await expect(atMost).toHaveValue('');
  await expect(atLeast).toHaveValue('100.01');
  await expect(chips).toHaveText(['Over €100']);
  // Emptied, the filter is gone, and its chip stays under the open panel, named for the filter, until the panel closes.
  await atLeast.fill('');
  await expect(page).not.toHaveURL(/amount/);
  await expect(chips).toHaveText(['Amount']);
  await expect(atLeast).toBeFocused();
  await atMost.fill('30');
  await expect(chips).toHaveText(['At most €30']);
  await atMost.fill('');
  await expect(page).not.toHaveURL(/amount/);
  await expect(chipPanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chipPanel).toBeHidden();
  await expect(chips).toHaveCount(0);

  // A quick range of Amount or Date is a value the search box finds and sets.
  await page.getByTestId('bank-transaction-filters-trigger').click();
  await filterSearch.fill('under');
  await expect(found).toHaveText(['Under €10Amount']);
  const underTen = listed({'filter[amount][max]': '9.99'});
  await found.click();
  expect((await underTen).ok()).toBe(true);
  await expect(found).toHaveAttribute('aria-pressed', 'true');
  await filterSearch.fill('this mon');
  await expect(found).toHaveText(['This monthDate']);
  await found.click();
  await expect(page).toHaveURL(/[?&]date=/);
  await expect(found).toHaveAttribute('aria-pressed', 'true');

  // A merchant is found by the server: the box says it is searching until the answer is in.
  const merchants = (await (await page.request.get(`${API_URL}/merchants`)).json()) as {
    merchants: {name: string}[];
  };
  let releaseMerchants!: () => void;
  const merchantsHeld = new Promise<void>((resolve) => (releaseMerchants = resolve));
  await page.route(/\/merchants\?search=/, async (route) => {
    await merchantsHeld;
    await route.continue();
  });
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
  await filterSearch.fill(merchants.merchants[0].name);
  await expect(found.filter({hasText: merchants.merchants[0].name}).first()).toContainText(
    'Merchant',
  );
  await filterSearch.fill('');
  await closeTransactionFilters(page);
  await expect(chips).toHaveText(['This month', 'Under €10']);
});

for (const mobile of [false, true]) {
  test(`connected internal movements remain editable after opening a category’s transactions (${mobile ? 'mobile' : 'desktop'})`, async ({
    page,
  }) => {
    await page.setViewportSize({width: mobile ? 390 : 1440, height: 900});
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
    await openTransactionFilter(page, 'Cash flow');
    const parent = page.getByRole('option', {name: 'Internal movements', exact: true});
    const exchange = page.getByRole('option', {name: 'Currency exchange', exact: true});
    const transfer = page.getByRole('option', {name: 'Own transfer', exact: true});
    await parent.click();
    await expect(exchange).toHaveAttribute('data-filter-selected', 'true');
    await expect(transfer).toHaveAttribute('data-filter-selected', 'true');
    await expect(parent).toHaveAttribute('data-filter-selected', 'true');
    await expect
      .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
      .toEqual(['SPENDING', 'INTERNAL']);
    await exchange.click();
    await expect(parent).toHaveAttribute('data-filter-selected', 'mixed');
    await expect(parent).toHaveAccessibleDescription('Partially selected');
    await expect
      .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
      .toEqual(['SPENDING', 'OWN_TRANSFER']);
    await exchange.click();
    await expect(parent).toHaveAttribute('data-filter-selected', 'true');
    await expect
      .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
      .toEqual(['SPENDING', 'INTERNAL']);
    // The chip beside the desktop popover names the filter's values; the phone sheet covers the chips.
    if (!mobile)
      await expect(
        page.getByRole('button', {name: 'Remove filter: Spending, Internal movements'}),
      ).toBeVisible();
    await parent.click();
    await expect(exchange).toHaveAttribute('data-filter-selected', 'false');
    await expect(transfer).toHaveAttribute('data-filter-selected', 'false');
    expect(new URL(page.url()).searchParams.get('date')).toBe(dateParam);
    await expect
      .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
      .toEqual(['SPENDING']);
  });
}

function internalFilterLabel(values: string[]) {
  if (values.includes('INTERNAL') || values.length === 2) return 'Internal movements';
  if (values[0] === 'OWN_TRANSFER') return 'Own transfer';
  return 'Currency exchange';
}

for (const mobile of [false, true]) {
  for (const [key, values, remaining] of [
    ['cashFlows', ['INTERNAL'], 'OWN_TRANSFER'],
    ['cashFlows', ['CURRENCY_EXCHANGE', 'OWN_TRANSFER'], 'OWN_TRANSFER'],
    ['cashFlows', ['INTERNAL', 'CURRENCY_EXCHANGE'], 'OWN_TRANSFER'],
    ['cashFlows', ['CURRENCY_EXCHANGE'], 'OWN_TRANSFER'],
  ] as [string, string[], string][]) {
    test(`internal URL ${key} ${values.join('+')} can be narrowed and cleared (${mobile ? 'mobile' : 'desktop'})`, async ({
      page,
    }) => {
      await page.setViewportSize({width: mobile ? 390 : 1440, height: 900});
      const params = new URLSearchParams({
        [key]: JSON.stringify(values),
        baseAmount: 'PRESENT',
        categoryStatuses: JSON.stringify(['FAILED']),
      });
      await page.goto(`/transactions?${params}`);
      await expect(
        page.getByRole('button', {
          name: `Remove filter: ${internalFilterLabel(values)}`,
          exact: true,
        }),
      ).toBeVisible();
      await openTransactionFilter(page, 'Cash flow');
      const parent = page.getByRole('option', {name: 'Internal movements', exact: true});
      const both = values.includes('INTERNAL') || values.length === 2;
      await expect(parent).toHaveAttribute('data-filter-selected', both ? 'true' : 'mixed');
      await expect
        .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
        .toEqual(both ? ['INTERNAL'] : values);
      if (both) {
        await page.getByRole('option', {name: 'Currency exchange', exact: true}).click();
      } else {
        await parent.click();
        await expect(parent).toHaveAttribute('data-filter-selected', 'true');
        const removedLabel = remaining === 'OWN_TRANSFER' ? 'Currency exchange' : 'Own transfer';
        await page.getByRole('option', {name: removedLabel, exact: true}).click();
      }
      await expect(parent).toHaveAttribute('data-filter-selected', 'mixed');
      await expect
        .poll(() => JSON.parse(new URL(page.url()).searchParams.get('cashFlows')!) as string[])
        .toEqual([remaining]);
      const search = new URL(page.url()).searchParams;
      expect(search.get('baseAmount')).toBe('PRESENT');
      expect(JSON.parse(search.get('categoryStatuses')!)).toEqual(['FAILED']);
      await page
        .getByRole('option', {
          name: remaining === 'OWN_TRANSFER' ? 'Own transfer' : 'Currency exchange',
          exact: true,
        })
        .click();
      await expect(parent).toHaveAttribute('data-filter-selected', 'false');
      await expect.poll(() => new URL(page.url()).searchParams.has('cashFlows')).toBe(false);
    });
  }
}

test('a bound that Back drops from the address leaves its field, and stays dropped when the Amount panel closes', async ({
  page,
}) => {
  await page.goto('/transactions');
  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  const panel = await openTransactionFilter(page, 'Amount');
  const atLeast = panel.getByRole('textbox', {name: 'At least'});

  // Back drops a bound from the address with the caret still in its field: the field follows, and closing the
  // panel leaves it dropped.
  await atLeast.fill('50');
  await expect(chips).toHaveText(['At least €50']);
  await page.goBack();
  await expect(page).not.toHaveURL(/amount/);
  await expect(atLeast).toHaveValue('');
  await closeTransactionFilters(page);
  await expect(chips).toHaveCount(0);
  await expect(page).not.toHaveURL(/amount/);
});

test('the Amount panel shows no error for a number on its way to an amount, one at once for text that can never be one', async ({
  page,
}) => {
  await page.goto('/transactions');
  const chips = page.getByRole('list', {name: 'Filters in force'}).locator('li[title]');
  const panel = await openTransactionFilter(page, 'Amount');
  const atLeast = panel.getByRole('textbox', {name: 'At least'});
  const atMost = panel.getByRole('textbox', {name: 'At most'});
  const error = panel.getByRole('alert');

  // Typed key by key, a decimal and a highest amount pass through text that is no amount yet; no error shows on
  // the way.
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

  // Text that can never be an amount is an error at once; a number left half typed, once typing pauses.
  await atMost.fill('300.123');
  expect(await error.count()).toBe(1);
  await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
  await atMost.fill('.');
  await expect(error).toHaveText('Enter an amount, such as 25 or 25.50.');
  await atMost.fill('3');
  await expect(error).toHaveText('The lowest amount is above the highest.');
  await expect(chips).toHaveText(['€25 – €300']);
});
