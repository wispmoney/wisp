import type {BankTransaction} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {
  AFTER_SEEDED_TRANSACTION_YEAR_NOW,
  SEEDED_TRANSACTION_YEAR_NOW,
} from '../../constants/seed.constants';
import {createAccount} from '../../data/account.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {API_URL, expect, test} from '../../fixtures';
import {
  fulfillJson,
  mockBankRefresh,
  mockJson,
  routeBankConnectionsApi,
  transformBankConnections,
} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  pageScroller,
  swipeDrawerDown,
  wheelPage,
} from '../../utils/layout';
import {rowTint} from '../../utils/row-state';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {
  closeTransactionFilters,
  filterChip,
  openTransactionFilter,
} from '../../utils/transaction-filters';

const CLASSIFY_TRANSACTION_ID = '00000000-0000-4000-8000-000000000012';
const DETAIL_TRANSACTION_ID = '00000000-0000-4000-8000-000000000011';

test.describe('bank transactions', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test('renders, searches, and opens the transaction detail inspector', async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
    await page.setViewportSize({width: 1280, height: 720});
    await page.goto('/transactions');

    const firstTransactionRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Coffee shop'});

    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(
      page.getByTestId('bank-transactions-summary-strip').getByRole('definition').first(),
    ).toHaveText(/^[\d,]+ transactions?$/);
    const day = page.getByRole('region', {name: 'Monday 24 August', exact: true});
    await expect(day.getByRole('heading', {name: 'Monday 24 August'})).toBeVisible();
    await expect(day.getByTestId(/^bank-transaction-row-/)).toContainText(['Coffee shop']);
    await expect(firstTransactionRow.getByTestId('ledger-row-category')).toHaveText(
      'Categorizing…',
    );
    await expect(firstTransactionRow.getByTestId('ledger-row-account')).toHaveCount(0);

    await page.getByTestId('bank-transactions-search').fill('does not exist');
    await expect(page.getByRole('heading', {name: 'No matching transactions'})).toBeVisible();
    await expect(page.getByText('Nothing matches "does not exist".')).toBeVisible();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toHaveCount(0);

    await page.getByRole('button', {name: 'Clear filters'}).click();
    await expect(page.getByText('Coffee shop')).toBeVisible();

    // Settings opened before typing pauses adds one history step, so Back closes it; the search applies then.
    await page.clock.install({time: SEEDED_TRANSACTION_YEAR_NOW});
    await page.getByTestId('bank-transactions-search').fill('Coffee shop');
    await page.getByTestId('app-sidebar').getByRole('link', {name: 'Settings'}).click();
    await expect(settingsDialog(page)).toBeVisible();
    // Past the search's typing pause.
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await page.goBack();
    await expect(settingsDialog(page)).toBeHidden();
    await page.clock.runFor(1000);
    await expect(page).toHaveURL(/\/transactions\?search=Coffee(\+|%20)shop$/);
    await page.clock.resume();

    await firstTransactionRow
      .getByRole('button', {name: /^Coffee shop /})
      .click({position: {x: 8, y: 8}});
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(page).toHaveURL(/\/transactions(?:\?.*)?$/);
    const openedUrl = new URL(page.url());
    expect(openedUrl.searchParams.get('transactionId')).toBe(DETAIL_TRANSACTION_ID);
    await expect(inspector).toBeVisible();
    await expect(inspector.getByRole('heading', {name: 'Coffee shop', exact: true})).toBeVisible();
    await expect(inspector.getByTestId('bank-transaction-detail-amount')).toHaveText('-€4.50');
    await expect(inspector.getByTestId('transaction-properties').getByRole('term')).toContainText([
      'Category',
      'Paid from',
      'Date',
      'Type',
      'Note',
      'Tags',
    ]);
    await expect(inspector.getByRole('switch', {name: 'Leave out of totals'})).toBeVisible();
    await expect(inspector.getByRole('switch', {name: 'Own transfer'})).toBeVisible();
    await expect(inspector.getByTestId('transaction-account')).toContainText(
      /^Paid from.*Daily spending/,
    );
    await expect(inspector.getByText('Card Payment', {exact: true})).toBeVisible();
    const bankDetails = inspector.getByRole('button', {name: 'Bank details', exact: true});
    await expect(bankDetails).toHaveAttribute('aria-expanded', 'false');
    await expect(inspector.getByText('Original description', {exact: true})).toBeHidden();
    await bankDetails.click();
    await expect(bankDetails).toHaveAttribute('aria-expanded', 'true');
    const transactionDetails = inspector.getByTestId('bank-details-fold');
    const descriptionDetail = transactionDetails
      .getByText('Original description', {exact: true})
      .locator('..');
    await expect(descriptionDetail).toContainText('Coffee shop');
    await expect(transactionDetails.getByText('Merchant category code')).toBeVisible();
    await expect(transactionDetails.getByText('Transaction date')).toBeVisible();
    await expect(transactionDetails.getByText('Provider classification')).toBeVisible();
    await expect(inspector.getByText('100.50 EUR')).toBeVisible();
    await expect(inspector.getByText('4.50 USD')).toBeVisible();
    await expect(inspector.getByText('1 USD ≈ 0.9234 EUR (SPOT)', {exact: true})).toBeVisible();
    await expect(
      inspector.getByText('0.923400000000000000 USD (SPOT)', {exact: true}),
    ).not.toBeVisible();
    await expect(inspector.getByText('reference-coffee (RF)')).toBeVisible();
    await expect(inspector.getByTestId('bank-transaction-category-control')).toBeVisible();
    await expect(inspector.getByTestId('bank-transaction-category-status')).toHaveText(
      'Categorizing…',
    );

    const closeButton = inspector.getByRole('button', {name: 'Close transaction details'});
    await closeButton.click();
    await expect(inspector).toBeHidden();
    expect(new URL(page.url()).searchParams.has('transactionId')).toBe(false);
  });

  test('renders currency exchanges as internal activity rather than categories', async ({page}) => {
    let exchangeTransaction: Record<string, unknown> | undefined;

    await page.route('**/bank-transactions/currency-exchange-fixture', async (route) => {
      if (!exchangeTransaction) {
        await route.continue();
        return;
      }
      await fulfillJson(route, exchangeTransaction);
    });

    await page.route('**/bank-transactions?*', async (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) {
        await route.continue();
        return;
      }
      const url = new URL(route.request().url());

      if (url.searchParams.get('filter[cashFlows][]') === 'CURRENCY_EXCHANGE') {
        const pageIndex = url.searchParams.get('pagination[pageIndex]');
        await fulfillJson(route, {
          transactions: pageIndex === '0' ? [exchangeTransaction] : [],
          total: 1,
        });
        return;
      }

      const response = await route.fetch();
      const payload = (await response.json()) as {
        transactions: Array<Record<string, unknown>>;
        total: number;
      };
      const existingExchangeTransaction = payload.transactions.find(
        (transaction) => transaction.financialEventType === 'CURRENCY_EXCHANGE',
      );
      exchangeTransaction = existingExchangeTransaction ?? {
        ...payload.transactions[0],
        id: 'currency-exchange-fixture',
        description: 'Exchanged to GBP',
        displayDescription: 'Exchanged to GBP',
        amount: '-10.00000000',
        currency: 'EUR',
        creditDebitIndicator: 'DBIT',
        direction: 'EXPENSE',
        category: null,
        categoryStatus: 'NOT_APPLICABLE',
        categorySource: null,
        financialEventType: 'CURRENCY_EXCHANGE',
        financialEventSource: 'RULE',
        financialEventRuleVersion: 'provider-currency-exchange-v1',
        cashFlowTreatment: 'INTERNAL',
        exchangeRate: null,
        instructedAmount: null,
        instructedCurrency: null,
      };
      const shouldInjectExchange = url.searchParams.get('pagination[pageIndex]') === '0';
      await route.fulfill({
        response,
        json: {
          ...payload,
          transactions:
            existingExchangeTransaction || !shouldInjectExchange
              ? payload.transactions
              : [exchangeTransaction, ...payload.transactions],
          total: existingExchangeTransaction ? payload.total : payload.total + 1,
        },
      });
    });

    await page.goto('/transactions');

    const exchangeRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Currency exchange'});
    await expect(exchangeRow).toHaveCount(1);
    await expect(exchangeRow.getByTestId('ledger-row-category')).toHaveText('Currency exchange');

    await exchangeRow.getByRole('button', {name: /^Exchanged to GBP /}).click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector).toBeVisible();
    await expect(inspector.getByText('Currency exchange', {exact: true}).first()).toBeVisible();
    const movement = inspector.getByRole('region', {name: 'Internal movement'});
    await expect(movement.getByRole('heading', {name: 'One currency to another'})).toBeVisible();
    await expect(movement).toContainText('Excluded from income and spending');
    await expect(inspector.getByRole('combobox', {name: 'Transaction category'})).toHaveCount(0);
    await expect(movement.getByText('Exchange rate unavailable', {exact: true})).toBeVisible();
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();

    const filters = await openTransactionFilter(page, 'Cash flow');
    const activityOption = filters.getByRole('option', {name: 'Currency exchange', exact: true});
    await expect(activityOption).toHaveAttribute('data-filter-selected', 'false');
    await activityOption.click();
    await expect(activityOption).toHaveAttribute('data-filter-selected', 'true');
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(1);
    await expect(
      page.getByTestId(/^bank-transaction-row-/).filter({hasText: 'Currency exchange'}),
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', {name: 'Remove filter: Currency exchange'}),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    await page.goto('/transactions');
    await openTransactionFilter(page, 'Cash flow');
    await page.getByRole('option', {name: 'Currency exchange', exact: true}).click();
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.goBack();
    await expect(page.getByTestId('bank-transaction-filters-trigger')).toBeVisible();
    await expect(
      page.getByTestId(/^bank-transaction-row-/).filter({hasText: 'Coffee shop'}),
    ).toBeVisible();

    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/transactions');
    const sheet = await openTransactionFilter(page, 'Cash flow');
    await sheet.getByRole('option', {name: 'Currency exchange', exact: true}).click();
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(1);
    await expect(page.getByTestId('ledger-row-meta')).toHaveText('Currency exchange');
  });

  test('does not show the bank account filter when there is one account', async ({page}) => {
    await page.goto('/transactions');
    await page.getByTestId('bank-transaction-filters-trigger').click();
    const filters = page.getByTestId('bank-transaction-filters');

    await expect(filters.getByRole('button', {name: /^Cash flow/})).toBeVisible();
    await expect(filters.getByRole('button', {name: /^Bank accounts/})).toHaveCount(0);
  });

  test('does not count inactive accounts when deciding whether to show the filter', async ({
    page,
  }) => {
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        bankAccounts: connection.bankAccounts.map((account) => ({...account, isActive: false})),
      })),
    );

    await page.goto('/transactions');
    await page.getByTestId('bank-transaction-filters-trigger').click();
    const filters = page.getByTestId('bank-transaction-filters');

    await expect(filters.getByRole('button', {name: /^Cash flow/})).toBeVisible();
    await expect(filters.getByRole('button', {name: /^Bank accounts/})).toHaveCount(0);
  });

  test('says in the filters when bank accounts cannot be loaded and how long to wait, and loads them on Try again', async ({
    page,
  }) => {
    let available = false;
    await routeBankConnectionsApi(page, async (route) => {
      if (available) return route.fallback();
      await fulfillJson(route, {retryAfterSeconds: 30}, 429);
    });

    await page.goto('/transactions');
    const filters = await openTransactionFilter(page, 'Bank accounts');
    const alert = filters.getByRole('alert');
    await expect(alert.getByRole('heading')).toHaveText("Couldn't load bank accounts");
    await expect(alert).toContainText('Too many requests for now. Try again in about 30 seconds.');
    await expect(alert).toContainText(/429 · \d{2}:\d{2}/);
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

    available = true;
    await alert.getByRole('button', {name: 'Try again'}).click();
    await expect(filters.getByRole('button', {name: /^Cash flow/})).toBeVisible();
    await expect(filters.getByRole('button', {name: /^Bank accounts/})).toHaveCount(0);
  });

  test('uses concise display descriptions while keeping raw descriptions in details', async ({
    page,
  }) => {
    const googlePayDescription =
      'BEA, Google Pay Synthetic Market,PAS998 NR:TEST01, 01.01.30/10:00 SAMPLE';
    const sepaIdealDescription =
      'SEPA iDEAL/Wero IBAN: NL00BANK00000000000000 BIC: BANKNL2A Naam: Synthetic Shop Omschrijving: order-123 Kenmerk: 01-01-2030 10:00';
    const sepaTransferDescription =
      'SEPA Overboeking IBAN: GB00BANK00000000000000 BIC: BANKGB21 Naam: Synthetic Recipient Kenmerk: NOTPROVIDED';
    const regularCardDescription = 'BEA, Synthetic Cafe,PAS997 NR:123456, 02.01.30/11:00 SAMPLE';
    const atmCardDescription =
      'GEA, Betaalpas *Synthetic Bank,PAS998 NR:00000001, 03.01.30/12:00 SAMPLE-ATM1, Land: BEL';
    const unrelatedGooglePayDescription =
      'Transfer note: Google Pay shared dinner reimbursement for September';
    const ordinaryNaamDescription = 'Payment note: Naam: not a structured counterparty label';
    const longUnstructuredDescription =
      'A long bank description without a provider-specific structure that should use the available counterparty label';

    await page.route('**/bank-transactions?*', async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as {
        transactions: Array<Record<string, unknown>>;
      };
      payload.transactions[0] = {
        ...payload.transactions[0],
        description: googlePayDescription,
        displayDescription: 'Synthetic Market,PAS998',
        counterpartyName: null,
      };
      payload.transactions[1] = {
        ...payload.transactions[1],
        description: sepaIdealDescription,
        displayDescription: 'Synthetic Shop',
        counterpartyName: 'Synthetic Shop',
      };
      payload.transactions[2] = {
        ...payload.transactions[2],
        description: sepaTransferDescription,
        displayDescription: 'Synthetic Recipient',
        counterpartyName: null,
      };
      payload.transactions[3] = {
        ...payload.transactions[3],
        description: regularCardDescription,
        displayDescription: 'Synthetic Cafe,PAS997',
        counterpartyName: null,
      };
      payload.transactions[4] = {
        ...payload.transactions[4],
        description: longUnstructuredDescription,
        displayDescription: 'Synthetic Counterparty',
        counterpartyName: 'Synthetic Counterparty',
      };
      payload.transactions[5] = {
        ...payload.transactions[5],
        description: atmCardDescription,
        displayDescription: 'Betaalpas *Synthetic Bank,PAS998',
        counterpartyName: null,
      };
      const transactionWithoutDisplayDescription = {...payload.transactions[6]};
      delete transactionWithoutDisplayDescription.displayDescription;
      payload.transactions[6] = {
        ...transactionWithoutDisplayDescription,
        description: unrelatedGooglePayDescription,
        counterpartyName: null,
      };
      payload.transactions[7] = {
        ...payload.transactions[7],
        description: ordinaryNaamDescription,
        displayDescription: 'API-provided ordinary title',
        counterpartyName: null,
      };
      await route.fulfill({response, json: payload});
    });
    await page.route(`**/bank-transactions/${DETAIL_TRANSACTION_ID}`, async (route) => {
      const response = await route.fetch();
      const payload = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: {
          ...payload,
          description: googlePayDescription,
          displayDescription: 'API detail title',
          counterpartyName: null,
        },
      });
    });

    await page.goto('/transactions');

    const rows = page.getByTestId(/^bank-transaction-row-/);
    await expect(rows.nth(0).getByText('Synthetic Market,PAS998', {exact: true})).toBeVisible();
    await expect(rows.nth(1).getByText('Synthetic Shop', {exact: true})).toBeVisible();
    await expect(rows.nth(2).getByText('Synthetic Recipient', {exact: true})).toBeVisible();
    await expect(rows.nth(3).getByText('Synthetic Cafe,PAS997', {exact: true})).toBeVisible();
    await expect(rows.nth(4).getByText('Synthetic Counterparty', {exact: true})).toBeVisible();
    await expect(
      rows.nth(5).getByText('Betaalpas *Synthetic Bank,PAS998', {exact: true}),
    ).toBeVisible();
    await expect(rows.nth(6).getByText(unrelatedGooglePayDescription, {exact: true})).toBeVisible();
    await expect(rows.nth(7).getByText('API-provided ordinary title', {exact: true})).toBeVisible();
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(
      googlePayDescription,
    );
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(
      sepaIdealDescription,
    );
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(
      sepaTransferDescription,
    );
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(
      regularCardDescription,
    );
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(
      longUnstructuredDescription,
    );
    await expect(page.getByTestId('bank-transaction-ledger')).not.toContainText(atmCardDescription);

    await rows
      .nth(0)
      .getByRole('button', {name: /^Synthetic Market,PAS998 /})
      .click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByRole('heading', {name: 'API detail title'})).toBeVisible();
    await inspector.getByRole('button', {name: 'Bank details', exact: true}).click();
    await expect(inspector.getByText(googlePayDescription, {exact: true})).toBeVisible();
  });

  test('reopens a transaction inspector from the list and its shareable URL', async ({page}) => {
    // Opens and closes the inspector four times, each waiting out its animation: WebKit takes about 10 s.
    test.slow();
    await page.setViewportSize({width: 1100, height: 500});
    await page.goto('/transactions');

    const scroller = pageScroller(page);
    const lastRow = page.getByTestId(/^bank-transaction-row-/).last();
    await expect(lastRow).not.toBeInViewport();
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(lastRow).toBeInViewport();
    const rowTop = (await boxOf(lastRow)).y;
    await lastRow.getByRole('button').click();
    await expect(page.getByTestId('bank-transaction-inspector')).toBeVisible();
    await animationsSettled(lastRow);
    expect((await boxOf(lastRow)).y).toBeCloseTo(rowTop, 0);
    await wheelPage(lastRow, -100);
    const closeTop = (await boxOf(lastRow)).y;
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('bank-transaction-inspector')).toBeHidden();
    await animationsSettled(lastRow);
    expect((await boxOf(lastRow)).y).toBeCloseTo(closeTop, 0);

    const transactionTrigger = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Coffee shop'})
      .getByRole('button', {name: /^Coffee shop /});
    await transactionTrigger.click();

    const sharedUrl = page.url();
    expect(new URL(sharedUrl).searchParams.get('transactionId')).toBe(DETAIL_TRANSACTION_ID);

    // Wait until the opened transaction is saved for offline use, then change it on the server: after
    // a reload the inspector shows the transaction as Wisp has it now, not the saved copy.
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            localStorage.getItem('wisp-offline-cache')?.includes(`["bank-transaction","${id}"]`),
          DETAIL_TRANSACTION_ID,
        ),
      )
      .toBe(true);
    let serverTitle = 'Corner bakery';
    await page.route(`**/bank-transactions/${DETAIL_TRANSACTION_ID}`, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as object;
      await route.fulfill({response, json: {...body, displayDescription: serverTitle}});
    });

    await page.goto('/transactions');
    await transactionTrigger.click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByRole('heading', {name: 'Corner bakery'})).toBeVisible();

    serverTitle = 'Harbour kiosk';
    await page.goto(sharedUrl);
    await expect(inspector).toBeVisible();
    await expect(inspector.getByRole('heading', {name: 'Harbour kiosk'})).toBeVisible();
    expect(new URL(page.url()).searchParams.get('transactionId')).toBe(DETAIL_TRANSACTION_ID);
    await scroller.evaluate((element) =>
      element.scrollTo(0, element.scrollHeight - element.clientHeight - 250),
    );
    await animationsSettled(lastRow);
    // The opened row is off screen, so the first row in view holds still.
    const firstInView = page.getByTestId(
      await page.evaluate(() =>
        [...document.querySelectorAll('main [data-testid^="bank-transaction-row-"]')]
          .find((row) => row.getBoundingClientRect().bottom > 0)!
          .getAttribute('data-testid')!,
      ),
    );
    const sharedCloseTop = (await boxOf(firstInView)).y;
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();
    await expect(inspector).toBeHidden();
    await animationsSettled(firstInView);
    expect((await boxOf(firstInView)).y).toBeCloseTo(sharedCloseTop, 0);
  });

  test('presents transaction detail in a responsive inspector', async ({page}) => {
    test.slow();
    await mockBankRefresh(page);
    for (const viewport of [
      {width: 1440, height: 900},
      {width: 393, height: 852},
      {width: 320, height: 852},
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/transactions');

      const firstTransactionRow = page
        .getByTestId(/^bank-transaction-row-/)
        .filter({hasText: 'Coffee shop'});
      const descriptionTrigger = firstTransactionRow.getByRole('button', {
        name: /^Coffee shop /,
      });
      await descriptionTrigger.click();

      const inspector = page.getByTestId('bank-transaction-inspector');
      await expect(inspector).toBeVisible();
      expect(new URL(page.url()).searchParams.get('transactionId')).toBe(DETAIL_TRANSACTION_ID);
      expect(await inspector.getAttribute('role')).toBe(viewport.width < 1024 ? 'dialog' : null);
      await expect(
        inspector.getByRole('heading', {name: 'Coffee shop', exact: true}),
      ).toBeVisible();
      await expect(inspector.getByTestId('bank-transaction-category-control')).toBeVisible();
      await expect(inspector.getByTestId('transaction-account')).toContainText('Daily spending');
      const bankDetails = inspector.getByRole('button', {name: 'Bank details', exact: true});
      await expect(bankDetails).toHaveAttribute('aria-expanded', 'false');
      await bankDetails.click();
      await expect(bankDetails).toHaveAttribute('aria-expanded', 'true');
      await expect(inspector.getByText('Original description', {exact: true})).toBeVisible();
      await expect(inspector.getByText('Transaction date', {exact: true})).toBeVisible();
      const amount = inspector.getByTestId('bank-transaction-detail-amount');
      await expect(amount).toBeVisible();

      const bankDetailsFields = inspector.getByTestId('bank-details-fold').locator('dl');
      const detailColumns = await bankDetailsFields.evaluate(
        (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
      );
      // The rail and a phone's sheet are narrow, so the bank details stack in one column.
      expect(detailColumns).toBe(1);
      await expectNoHorizontalOverflow(page);

      const inspectorBox = await boxOf(inspector);
      expect(inspectorBox.width).toBeLessThanOrEqual(viewport.width);
      const inspectorBody = inspector.getByTestId('bank-transaction-inspector-body');
      const inspectorViewport = inspectorBody.locator('[data-radix-scroll-area-viewport]');
      await expect(inspectorViewport).toHaveCount(1);
      expect(await inspectorViewport.evaluate((element) => element.scrollHeight)).toBeGreaterThan(
        await inspectorViewport.evaluate((element) => element.clientHeight),
      );
      const close = inspector.getByRole('button', {name: 'Close transaction details'});
      const [closeBeforeScroll, amountBeforeScroll] = await Promise.all([
        boxOf(close),
        boxOf(amount),
      ]);
      await inspectorViewport.hover();
      await page.mouse.wheel(0, 500);
      await expect
        .poll(() => inspectorViewport.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0);
      // Read once the wheel's scroll has carried the content: a first nonzero scrollTop can come before it moves on.
      await expect.poll(async () => (await boxOf(amount)).y).toBeLessThan(amountBeforeScroll.y);
      if (viewport.width >= 1024)
        expect((await boxOf(close)).y).toBeCloseTo(closeBeforeScroll.y, 0);
      else expect((await boxOf(close)).y).toBeLessThan(closeBeforeScroll.y);
      await expect(inspector.getByRole('switch', {name: 'Own transfer'})).toBeVisible();

      if (viewport.width < 1024) await swipeDrawerDown(page, inspector);
      else await inspector.getByRole('button', {name: 'Close transaction details'}).click();
      await expect(inspector).toBeHidden();
      expect(new URL(page.url()).searchParams.has('transactionId')).toBe(false);
      await expect(descriptionTrigger).toBeFocused();
    }
  });

  for (const viewport of [
    {width: 1440, height: 900},
    {width: 393, height: 852},
  ]) {
    test(`while a transaction loads at ${viewport.width}px, its placeholders sit where its header, fields and switches land`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      let answer = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      await page.route(`**/bank-transactions/${DETAIL_TRANSACTION_ID}`, async (route) => {
        await answered;
        await route.fallback();
      });
      const inspector = page.getByTestId('bank-transaction-inspector');
      const parts = () =>
        inspector.evaluate((root) => {
          const top = root.getBoundingClientRect().top;
          const placeholder = root.querySelector(
            '[data-testid="transaction-properties-placeholder"]',
          );
          const properties =
            placeholder ?? root.querySelector('[data-testid="transaction-properties"]')!;
          return [
            ...root.querySelectorAll('header > *'),
            ...properties.querySelectorAll(
              ':scope dl > div, :scope > div, :scope > p, :scope > section',
            ),
          ].map((element) => {
            const {y, height} = element.getBoundingClientRect();
            return {y: y - top, height};
          });
        });
      let before;
      try {
        await page.goto(`/transactions?transactionId=${DETAIL_TRANSACTION_ID}`);
        await expect(
          inspector.getByRole('status', {name: 'Loading bank transaction'}),
        ).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        before = await parts();
      } finally {
        answer();
      }
      await expect(inspector.getByTestId('bank-transaction-detail-amount')).not.toBeEmpty();
      await expect(inspector.getByRole('status', {name: 'Loading bank transaction'})).toHaveCount(
        0,
      );
      const after = await parts();
      expect(after).toHaveLength(before.length);
      // A note field is a fraction of a pixel taller than a one-line value.
      after.forEach((part, index) => {
        expect(Math.abs(part.y - before[index].y)).toBeLessThanOrEqual(1);
        expect(Math.abs(part.height - before[index].height)).toBeLessThanOrEqual(1);
      });
    });
  }

  test('shows a retryable error state inside the transaction inspector', async ({page}) => {
    await mockJson(
      page,
      `**/bank-transactions/${DETAIL_TRANSACTION_ID}`,
      {message: 'Synthetic detail failure'},
      500,
    );
    await page.goto('/transactions');

    const transactionRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Coffee shop'});
    await transactionRow.getByRole('button', {name: /^Coffee shop /}).click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(
      inspector.getByRole('heading', {name: "Couldn't load this transaction"}),
    ).toBeVisible();
    await expect(inspector.getByRole('button', {name: 'Try again'})).toBeVisible();
  });

  test('explains when a transaction no longer exists', async ({page}) => {
    await mockJson(
      page,
      `**/bank-transactions/${DETAIL_TRANSACTION_ID}`,
      {message: 'Transaction not found'},
      404,
    );
    await page.goto('/transactions');

    const transactionRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Coffee shop'});
    await transactionRow.getByRole('button', {name: /^Coffee shop /}).click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector.getByRole('heading', {name: 'Transaction not found'})).toBeVisible();
    await expect(inspector.getByRole('button', {name: 'Close transaction details'})).toBeVisible();
  });

  test('filters seeded transactions by bank account and booking date', async ({page}) => {
    await transformBankConnections(page, (connections) => {
      const firstConnection = connections[0];
      firstConnection.bankAccounts = [
        ...firstConnection.bankAccounts,
        {
          ...firstConnection.bankAccounts[0],
          id: '00000000-0000-4000-8000-000000000097',
          name: 'Secondary account',
          alias: 'Secondary spending',
        },
      ];
      return connections;
    });
    await page.goto('/transactions');

    await openTransactionFilter(page, 'Bank accounts');
    await expect(page.getByRole('option', {name: /Daily spending/})).toBeVisible();
    await page.getByRole('option', {name: /Daily spending/}).click();
    await expect(page).toHaveURL(/bankAccountIds/);
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('bank-transaction-filters')).toBeHidden();

    await openTransactionFilter(page, 'Date');
    await page.getByRole('radio', {name: 'Custom', exact: true}).click();
    for (let monthIndex = 0; monthIndex < 24; monthIndex += 1) {
      if (await page.getByText('August 2026', {exact: true}).isVisible()) break;
      await page.getByRole('button', {name: 'Go to previous month'}).click();
    }
    await page.getByRole('dialog').getByRole('gridcell', {name: '24'}).last().click();

    await expect(page).toHaveURL(/[?&]date=/);
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(page.getByText('Provider purchase')).not.toBeVisible();
  });

  test('picks a ready-made date range from the list, and days from the calendar under Custom', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 720});
    await page.goto('/transactions');

    const panel = await openTransactionFilter(page, 'Date');
    const ranges = panel.getByRole('radiogroup', {name: 'Date range'});
    const range = (name: string) => ranges.getByRole('radio', {name, exact: true});
    const calendar = panel.getByRole('grid');
    await expect(ranges.getByRole('radio')).toHaveText([
      'This week',
      'Last week',
      'This month',
      'Last month',
      'Last 30 days',
      'This year',
      'Last year',
      'Last 365 days',
      'Custom',
    ]);
    await expect(ranges.getByRole('radio', {checked: true})).toHaveCount(0);
    await expect(calendar).toHaveCount(0);

    // A ready-made range applies at once and needs no calendar.
    await range('Last year').click();
    const lastYear = new Date().getFullYear() - 1;
    await expect(page).toHaveURL(/[?&]date=/);
    await expect(page.getByRole('button', {name: 'Remove filter: Last year'})).toBeVisible();
    await expect(ranges.getByRole('radio', {checked: true})).toHaveText(['Last year']);
    await expect(calendar).toHaveCount(0);

    // Custom opens the calendar on the range in force, which stays until a day is picked.
    await range('Custom').click();
    await expect(ranges.getByRole('radio', {checked: true})).toHaveText(['Custom']);
    await expect(calendar).toBeVisible();
    await expect(page.getByRole('button', {name: 'Remove filter: Last year'})).toBeVisible();
    const year = page.getByRole('combobox', {name: 'Year', exact: true});
    await expect(year).toHaveText(String(lastYear));

    const targetYear = lastYear - 2;
    await year.click();
    const pickedYear = page.getByRole('option', {name: String(lastYear), exact: true});
    await expect(pickedYear).toHaveAttribute('data-state', 'checked');
    await expect.poll(() => rowTint(pickedYear)).toBe('selection-hover');
    await page.getByRole('option', {name: String(targetYear), exact: true}).click();
    await page.getByRole('combobox', {name: 'Month', exact: true}).click();
    await page.getByRole('option', {name: 'March', exact: true}).click();
    await expect(page.getByText(`March ${targetYear}`, {exact: true})).toBeAttached();
    await page.getByRole('gridcell', {name: '10', exact: true}).click();
    await page.getByRole('gridcell', {name: '20', exact: true}).click();
    const dayCell = (day: string) =>
      page.getByRole('gridcell', {name: day, exact: true}).locator('..');
    await expect.poll(() => rowTint(dayCell('15'))).toBe('selection');
    expect(await rowTint(dayCell('25'))).toBe('none');

    await expect(
      page.getByRole('button', {
        name: `Remove filter: 10 Mar ${targetYear} – 20 Mar ${targetYear}`,
      }),
    ).toBeVisible();

    // Opened again on days no ready-made range covers, the panel has Custom chosen and its calendar showing.
    await page.keyboard.press('Escape');
    await openTransactionFilter(page, 'Date');
    await expect(ranges.getByRole('radio', {checked: true})).toHaveText(['Custom']);
    await expect(calendar).toBeVisible();
    // Days picked there keep the calendar open, whatever range they make.
    await page.getByRole('gridcell', {name: '10', exact: true}).click();
    await expect(page).not.toHaveURL(/date=/);
    await expect(calendar).toBeVisible();
    await expect(ranges.getByRole('radio', {checked: true})).toHaveText(['Custom']);
    await range('This month').click();
    await expect(ranges.getByRole('radio', {checked: true})).toHaveText(['This month']);
    await expect(calendar).toHaveCount(0);
  });

  test('filters transactions by one or multiple categories', async ({page}) => {
    await page.route('**/bank-transactions?*', async (route) => {
      const requestUrl = new URL(route.request().url());
      const categoryValues = requestUrl.searchParams.getAll('filter[categories][]');
      const categorySourceValues = requestUrl.searchParams.getAll('filter[categorySources][]');
      if (categoryValues.length === 0 && categorySourceValues.length === 0) {
        await route.continue();
        return;
      }
      requestUrl.searchParams.delete('filter[categories][]');
      requestUrl.searchParams.delete('filter[categorySources][]');
      const response = await route.fetch({url: requestUrl.toString()});
      const payload = (await response.json()) as {
        transactions: Array<Record<string, unknown>>;
        total: number;
      };
      const categorizedAs = (index: number) => {
        if (index === 0) return {category: 'EATING_OUT', categorySource: 'MANUAL'};
        if (index === 1) return {category: 'SHOPPING', categorySource: 'HISTORY'};
        return {category: 'NEEDS_REVIEW', categorySource: 'AI'};
      };
      const categorizedTransactions = [
        ...payload.transactions.map((transaction, index) => {
          const {category, categorySource} = categorizedAs(index);
          return {...transaction, category, categoryStatus: 'COMPLETED', categorySource};
        }),
        {
          ...payload.transactions[payload.transactions.length - 1],
          id: '00000000-0000-4000-8000-000000000099',
          description: 'Uncategorized purchase',
          displayDescription: 'Uncategorized purchase',
          category: null,
          categoryStatus: 'PENDING',
          categorySource: null,
        },
      ];
      const transactions =
        categoryValues.length > 0
          ? categorizedTransactions.filter((transaction) =>
              categoryValues.includes(
                transaction.category === null ? 'UNCATEGORIZED' : String(transaction.category),
              ),
            )
          : categorizedTransactions;
      const sourceFilteredTransactions =
        categorySourceValues.length > 0
          ? transactions.filter((transaction) =>
              categorySourceValues.includes(String(transaction.categorySource)),
            )
          : transactions;

      await route.fulfill({
        response,
        json: {
          ...payload,
          transactions: sourceFilteredTransactions,
          total: sourceFilteredTransactions.length,
        },
      });
    });
    await page.goto('/transactions');

    const filters = await openTransactionFilter(page, 'Categories');
    await expect(filters.getByRole('option')).toHaveCount(22);
    await page.getByRole('option', {name: 'Eating out', exact: true}).click();

    const singleCategoryParam = new URL(page.url()).searchParams.get('categories');
    expect(singleCategoryParam).not.toBeNull();
    expect(JSON.parse(singleCategoryParam!)).toEqual(['EATING_OUT']);
    await expect(page.getByText('Coffee shop', {exact: true})).toBeVisible();
    await expect(page.getByText('Salary', {exact: true})).not.toBeVisible();

    const shoppingOption = page.getByRole('option', {name: 'Shopping', exact: true});
    await expect(shoppingOption).toHaveAttribute('aria-selected', 'false');
    await shoppingOption.click();

    const multipleCategoryParam = new URL(page.url()).searchParams.get('categories');
    expect(multipleCategoryParam).not.toBeNull();
    expect(JSON.parse(multipleCategoryParam!)).toEqual(['EATING_OUT', 'SHOPPING']);
    await expect
      .poll(() => rowTint(page.getByRole('option', {name: 'Eating out', exact: true})))
      .toBe('selection');
    expect(await rowTint(page.getByRole('option', {name: 'Groceries', exact: true}))).toBe('none');
    await expect(page.getByText('Coffee shop', {exact: true})).toBeVisible();
    await expect(
      page.getByTestId(/^bank-transaction-row-/).filter({hasText: 'Salary'}),
    ).toBeVisible();

    await expect(filterChip(page, 'Eating out, Shopping')).toBeVisible();
    const resetCategories = filters.getByRole('button', {name: 'Reset Categories', exact: true});
    await expect(resetCategories).toBeInViewport();
    expect(
      await resetCategories.evaluate((button) =>
        Boolean(button.closest('[data-radix-scroll-area-viewport]')),
      ),
    ).toBe(false);
    await expect(filters.getByRole('option', {name: 'Reset'})).toHaveCount(0);
    await resetCategories.click();
    await expect(page).not.toHaveURL(/categories=/);
    await expect(resetCategories).toHaveCount(0);
    await openTransactionFilter(page, 'Category source');
    await expect(filters.getByRole('option')).toHaveCount(3);
    await page.getByRole('option', {name: 'Manual', exact: true}).click();

    const manualSourceParam = new URL(page.url()).searchParams.get('categorySources');
    expect(manualSourceParam).not.toBeNull();
    expect(JSON.parse(manualSourceParam!)).toEqual(['MANUAL']);
    await expect(page.getByText('Coffee shop', {exact: true})).toBeVisible();
    await expect(page.getByText('Salary', {exact: true})).not.toBeVisible();

    await page.getByRole('option', {name: 'Manual', exact: true}).click();
    await page.getByRole('option', {name: 'From your history', exact: true}).click();
    const historySourceParam = new URL(page.url()).searchParams.get('categorySources');
    expect(historySourceParam).not.toBeNull();
    expect(JSON.parse(historySourceParam!)).toEqual(['HISTORY']);
    await expect(page.getByText('Salary', {exact: true})).toBeVisible();
    await expect(page.getByText('Coffee shop', {exact: true})).not.toBeVisible();

    await page.keyboard.press('Escape');
    // One filter in force has no Clear: its chip's × removes it.
    await expect(page.getByRole('button', {name: 'Clear', exact: true})).toHaveCount(0);
    await filterChip(page, 'From your history').click();
    await expect(page).not.toHaveURL(/categorySources=/);
    const clearedUrl = new URL(page.url());
    expect(clearedUrl.searchParams.has('categories')).toBe(false);
    expect(clearedUrl.searchParams.has('categorySources')).toBe(false);
    await expect(page.getByText('Salary', {exact: true})).toBeVisible();
    await page.unrouteAll({behavior: 'ignoreErrors'});
  });

  test('filters from the phone sheet one filter at a time and clears all values', async ({
    page,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/transactions');

    await page.getByTestId('bank-transaction-filters-trigger').click();
    const sheet = page.getByTestId('bank-transaction-filters');
    await expect(sheet.getByRole('heading', {name: 'Filter and sort', exact: true})).toBeVisible();
    await animationsSettled(sheet);
    const facets = sheet.getByRole('list').getByRole('button');
    await expect(facets).toHaveText([
      'Date',
      'Categories',
      'Merchant',
      'Amount',
      'Cash flow',
      'Tags',
      'Category source',
      'Newest first',
    ]);
    // The sheet's one button says how many transactions it will show.
    const show = sheet.getByRole('button', {name: /^Show \d+ transactions?$/});
    const shown = async () => Number(/\d+/.exec((await show.textContent())!)![0]);
    await expect(show).toBeVisible();
    const everyTransaction = await shown();
    await openTransactionFilter(page, 'Cash flow');
    const income = page.waitForResponse(
      (response) =>
        response.url().includes('filter%5BcashFlows%5D%5B%5D=INCOME') &&
        !response.url().includes('/totals'),
    );
    await sheet.getByRole('option', {name: 'Income', exact: true}).click();
    const {total: incomeTotal} = (await (await income).json()) as {total: number};
    expect(incomeTotal).toBeGreaterThan(0);
    expect(incomeTotal).toBeLessThan(everyTransaction);
    await expect.poll(shown).toBe(incomeTotal);
    await sheet.getByRole('button', {name: 'Reset Cash flow', exact: true}).click();
    await expect.poll(shown).toBe(everyTransaction);
    await sheet.getByRole('button', {name: 'Back to filters'}).click();
    for (const facet of await facets.all()) {
      expect((await boxOf(facet)).height).toBeGreaterThanOrEqual(44);
    }

    await facets.filter({hasText: 'Categories'}).click();
    await expect(sheet.getByRole('heading', {name: 'Categories', exact: true})).toBeVisible();
    await animationsSettled(sheet);
    expect((await boxOf(sheet)).height).toBeLessThanOrEqual(852 * 0.85 + 1);
    const groceries = sheet.getByRole('option', {name: 'Groceries', exact: true});
    expect((await boxOf(groceries)).height).toBeGreaterThanOrEqual(44);
    await groceries.click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual(['GROCERIES']);
    await sheet.getByRole('option', {name: 'Shopping', exact: true}).click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categories')!)).toEqual([
      'GROCERIES',
      'SHOPPING',
    ]);
    await sheet.getByRole('button', {name: 'Back to filters'}).click();
    await expect(facets.filter({hasText: 'Categories'})).toContainText('Groceries +1');

    await expect(sheet.getByRole('button', {name: /^Reset /})).toHaveCount(0);
    await openTransactionFilter(page, 'Category source');
    const resetSource = sheet.getByRole('button', {name: 'Reset Category source', exact: true});
    await expect(resetSource).toHaveCount(0);
    await sheet.getByRole('option', {name: 'Manual', exact: true}).click();
    expect(JSON.parse(new URL(page.url()).searchParams.get('categorySources')!)).toEqual([
      'MANUAL',
    ]);
    await expect(resetSource).toBeInViewport();
    expect(
      await resetSource.evaluate((button) =>
        Boolean(button.closest('[data-radix-scroll-area-viewport]')),
      ),
    ).toBe(false);
    await resetSource.click();
    await expect(page).not.toHaveURL(/categorySources=/);
    await expect(resetSource).toHaveCount(0);
    await sheet.getByRole('option', {name: 'Manual', exact: true}).click();
    await expect(page).toHaveURL(/categorySources=/);

    await openTransactionFilter(page, 'Date');
    await sheet.getByRole('radio', {name: 'This month', exact: true}).click();
    await expect(page).toHaveURL(/[?&]date=/);
    await sheet.getByRole('button', {name: 'Reset Date', exact: true}).click();
    await expect(page).not.toHaveURL(/[?&]date=/);

    await closeTransactionFilters(page);
    await expect(
      page
        .getByRole('list', {name: 'Filters in force'})
        .getByRole('button', {name: /^Remove filter/}),
    ).toHaveCount(2);
    await page.getByRole('button', {name: 'Clear', exact: true}).click();
    await expect(page).not.toHaveURL(/categorySources=/);
    const clearedUrl = new URL(page.url());
    expect(clearedUrl.searchParams.has('categories')).toBe(false);
    await expect(page.getByText('Salary', {exact: true})).toBeVisible();
  });

  test('reflows transaction records for a phone viewport', async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/transactions');

    const firstTransactionRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: 'Coffee shop'});
    const descriptionTrigger = firstTransactionRow.getByRole('button', {
      name: /^Coffee shop /,
    });

    await expect(
      page.getByRole('heading', {name: 'Transactions', exact: true, level: 1}),
    ).toBeVisible();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toBeVisible();
    // One header line: the title, then the search, Filter and sort, and More as touch-sized buttons.
    const [titleBox, ...buttonBoxes] = await Promise.all(
      [
        page.getByRole('heading', {name: 'Transactions', exact: true, level: 1}),
        page.getByRole('button', {name: 'Search', exact: true}),
        page.getByTestId('bank-transaction-filters-trigger'),
        page.getByRole('button', {name: 'More', exact: true}),
      ].map(boxOf),
    );
    for (const box of buttonBoxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y + box.height / 2).toBeCloseTo(titleBox.y + titleBox.height / 2, 0);
      expect(box.x + box.width).toBeLessThanOrEqual(393);
    }

    const meta = firstTransactionRow.getByTestId('ledger-row-meta');
    await expect(meta).toHaveText('Categorizing…');
    await expect(meta.locator('svg')).toHaveCount(1);
    await expect(firstTransactionRow.getByTestId('ledger-row-category')).toBeHidden();
    const [rowBox, tileBox] = await Promise.all([
      boxOf(firstTransactionRow),
      boxOf(firstTransactionRow.getByTestId('merchant-logo-tile')),
    ]);
    expect(Math.round(rowBox.height)).toBe(60);
    expect({width: tileBox.width, height: tileBox.height}).toEqual({width: 36, height: 36});
    await expectNoHorizontalOverflow(page);

    await descriptionTrigger.focus();
    await expect(descriptionTrigger).toBeFocused();
    await descriptionTrigger.press('Enter');
    const inspector = page.getByTestId('bank-transaction-inspector');
    await expect(inspector).toBeVisible();
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();
    await expect(inspector).toBeHidden();
    await expect(descriptionTrigger).toBeFocused();

    const orderSheet = await openTransactionFilter(page, 'Newest first', 'Sort by');
    const largestOut = orderSheet.getByRole('radio', {name: 'Largest out first'});
    await animationsSettled(orderSheet);
    for (const option of await orderSheet.getByRole('radio').all()) {
      expect((await boxOf(option)).height).toBeGreaterThanOrEqual(44);
    }
    await expect(orderSheet.getByRole('radio', {name: 'Newest first'})).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await largestOut.click();
    await closeTransactionFilters(page);
    expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
      by: 'amount',
      order: 'ASC',
    });
    await expect(page.getByRole('button', {name: 'Remove order: Largest out first'})).toBeVisible();
    await expect(page.getByRole('region', {name: /August/})).toHaveCount(0);
    await expect(meta).toHaveText(/^24 Aug ·Categorizing…$/);

    await page.clock.setFixedTime(AFTER_SEEDED_TRANSACTION_YEAR_NOW);
    await page.reload();
    await expect(meta).toHaveText(/^24 Aug 2026 ·/);
    await expectNoHorizontalOverflow(page);
  });

  test('keeps a selected booking date range within a phone viewport', async ({page}) => {
    await page.setViewportSize({width: 320, height: 852});
    await page.goto('/transactions');

    const sheet = await openTransactionFilter(page, 'Date');
    await sheet.getByRole('radio', {name: 'Custom', exact: true}).click();
    let dayButtons = sheet.locator('button[name="day"]:not([disabled]):not(.day-outside)');
    if ((await dayButtons.count()) < 2) {
      await sheet.getByRole('button', {name: 'Go to previous month'}).click();
      dayButtons = sheet.locator('button[name="day"]:not([disabled]):not(.day-outside)');
    }
    await dayButtons.nth(0).click();
    await dayButtons.nth(1).click();

    const calendar = sheet.getByTestId('bank-transaction-mobile-calendar');
    const metrics = await calendar.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    await sheet.getByRole('button', {name: 'Back to filters'}).click();
    await expect(sheet.getByRole('button', {name: /^Date/})).not.toHaveText('Date');
    await expectNoHorizontalOverflow(page);
  });

  test('orders by date in day groups and by amount in one flat list', async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
    await page.setViewportSize({width: 1280, height: 720});
    await page.goto('/transactions');
    await expect(page.getByText('Coffee shop', {exact: true})).toBeVisible();

    const rows = page.getByTestId(/^bank-transaction-row-/);
    const choose = async (current: string, next: string, sort: {by: string; order: string}) => {
      const matches = (rawUrl: string) => {
        const url = new URL(rawUrl);
        return (
          url.pathname.endsWith('/bank-transactions') &&
          url.searchParams.get('sort[by]') === sort.by &&
          url.searchParams.get('sort[order]') === sort.order
        );
      };
      const responsePromise = page.waitForResponse((response) => matches(response.url()));
      const menu = await openTransactionFilter(page, current, 'Sort by');
      const picked = menu.getByRole('radio', {name: current});
      await expect(picked).toHaveAttribute('aria-checked', 'true');
      await expect.poll(() => rowTint(picked)).toBe('selection');
      await menu.getByRole('radio', {name: next}).click();
      const response = await responsePromise;
      expect(response.ok()).toBe(true);
      const payload = (await response.json()) as {transactions: Array<{id: string}>};
      await expect(rows.first()).toHaveAttribute(
        'data-testid',
        `bank-transaction-row-${payload.transactions[0].id}`,
      );
      // The menu's row names the order in force.
      await expect(
        menu.getByRole('listitem').getByRole('button', {name: new RegExp(`^${next}`)}),
      ).toBeVisible();
      await closeTransactionFilters(page);
    };

    await choose('Newest first', 'Largest in first', {by: 'amount', order: 'DESC'});
    expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
      by: 'amount',
      order: 'DESC',
    });
    await expect(page.getByRole('region', {name: /August/})).toHaveCount(0);
    await expect(page.getByRole('list', {name: 'Transactions'})).toBeVisible();
    await expect(rows.filter({hasText: 'Coffee shop'})).toContainText('24 Aug');

    await choose('Largest in first', 'Largest out first', {by: 'amount', order: 'ASC'});
    expect(JSON.parse(new URL(page.url()).searchParams.get('sort')!)).toEqual({
      by: 'amount',
      order: 'ASC',
    });

    await choose('Largest out first', 'Oldest first', {by: 'date', order: 'ASC'});
    const days = page.getByRole('region', {name: /August/});
    const dayHeadings = days.getByRole('heading', {level: 2});
    await expect(days.first()).toBeVisible();
    const headings = await dayHeadings.allTextContents();
    expect(headings[headings.length - 1]).toBe('Monday 24 August');

    await choose('Oldest first', 'Newest first', {by: 'date', order: 'DESC'});
    expect(new URL(page.url()).searchParams.has('sort')).toBe(false);
    await expect(dayHeadings.first()).toHaveText('Monday 24 August');

    // A link ordered by a field the page no longer offers opens in the default order.
    await page.goto(
      `/transactions?sort=${encodeURIComponent(JSON.stringify({by: 'category', order: 'ASC'}))}`,
    );
    await expect(page.getByRole('button', {name: /^Remove order/})).toHaveCount(0);
    await expect(dayHeadings.first()).toHaveText('Monday 24 August');
  });

  test('preserves original values for mixed-currency amount results', async ({page}) => {
    await page.route('**/bank-transactions?*', async (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) {
        await route.continue();
        return;
      }

      const url = new URL(route.request().url());
      const sortBy = url.searchParams.get('sort[by]');
      const sortOrder = url.searchParams.get('sort[order]') as 'ASC' | 'DESC' | null;
      if (sortBy !== 'amount' || !sortOrder) {
        await route.continue();
        return;
      }

      const response = await route.fetch();
      const payload = (await response.json()) as {
        transactions: Array<Record<string, unknown>>;
        total: number;
      };
      const template = payload.transactions[0];
      const ronTransaction = {
        ...template,
        id: '00000000-0000-4000-8000-000000000201',
        description: 'Synthetic RON purchase',
        displayDescription: 'Synthetic RON purchase',
        amount: '100.00000000',
        currency: 'RON',
      };
      const eurTransaction = {
        ...template,
        id: '00000000-0000-4000-8000-000000000202',
        description: 'Synthetic EUR purchase',
        displayDescription: 'Synthetic EUR purchase',
        amount: '30.00000000',
        currency: 'EUR',
      };
      await route.fulfill({
        response,
        json: {
          ...payload,
          transactions:
            sortOrder === 'DESC'
              ? [eurTransaction, ronTransaction]
              : [ronTransaction, eurTransaction],
          total: 2,
        },
      });
    });

    await page.goto('/transactions');
    await openTransactionFilter(page, 'Newest first', 'Sort by');
    await page.getByRole('radio', {name: 'Largest in first'}).click();
    await closeTransactionFilters(page);

    const rows = page.getByTestId(/^bank-transaction-row-/);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Synthetic EUR purchase');
    await expect(rows.nth(0).getByTestId('ledger-row-amount')).toHaveText('+€30.00');
    await expect(rows.nth(1)).toContainText('Synthetic RON purchase');
    await expect(rows.nth(1).getByTestId('ledger-row-amount')).toContainText('RON');
    await expect(rows.nth(1).getByTestId('ledger-row-amount')).toContainText('100.00');
  });

  test('keeps worst-case transaction values readable and pending rows marked at every width', async ({
    page,
  }) => {
    // Four viewports of inspector checks run close to the default limit in WebKit.
    test.setTimeout(20_000);
    const sepaReference =
      '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/BIC/ABNANL2A/NAME/EXAMPLE-SHOP-BV/REMI/INV-2026-000123456789';
    let transactions: Array<Record<string, unknown>> = [];
    await page.route('**/bank-transactions?*', async (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const payload = (await response.json()) as {transactions: Array<Record<string, unknown>>};
      const template = payload.transactions[0];
      const synthetic = (id: number, overrides: Record<string, unknown>) => ({
        ...template,
        id: `00000000-0000-4000-8000-${String(300 + id).padStart(12, '0')}`,
        financialEventType: null,
        financialEventSource: null,
        currencyExchangeCounterpart: null,
        ownTransfer: null,
        ownTransferOverride: null,
        ...overrides,
      });
      transactions = [
        synthetic(1, {
          description: 'Synthetic large expense',
          displayDescription: 'Synthetic large expense',
          amount: '-12345678.90000000',
          currency: 'EUR',
        }),
        synthetic(2, {
          description: 'Synthetic large refund',
          displayDescription: 'Synthetic large refund',
          amount: '-12345678.90000000',
          currency: 'CHF',
        }),
        synthetic(3, {
          description: sepaReference,
          displayDescription: sepaReference,
          amount: '-250.00000000',
          currency: 'EUR',
          transactionStatus: 'PDNG',
        }),
        synthetic(4, {
          description: 'Synthetic rounding remainder',
          displayDescription: 'Synthetic rounding remainder',
          amount: '-0.00400000',
          currency: 'EUR',
        }),
      ];
      await route.fulfill({response, json: {transactions, total: 1284}});
    });
    await page.route('**/bank-transactions/00000000-0000-4000-8000-0000000003*', async (route) => {
      const transaction = transactions.find((candidate) =>
        new URL(route.request().url()).pathname.endsWith(`/${String(candidate.id)}`),
      );
      if (transaction) await fulfillJson(route, transaction);
      else await route.continue();
    });
    await mockJson(page, '**/bank-transactions/*/recurring?**', null);
    await mockJson(page, '**/bank-transactions/totals?**', {
      baseCurrency: 'EUR',
      spending: '24691357.80',
      income: '0.00',
      net: '-24691357.80',
      count: 1284,
      excluded: {missingBaseAmount: 0},
    });

    const rows = page.getByTestId(/^bank-transaction-row-/);
    const readClippedAmounts = () =>
      rows.evaluateAll((elements) =>
        elements.flatMap((row) => {
          const amount = row.querySelector('[data-testid="ledger-row-amount"]');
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

    for (const viewport of [
      {width: 1440, height: 900},
      {width: 1024, height: 768},
      {width: 768, height: 1024},
      {width: 320, height: 852},
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/transactions');
      await expect(rows).toHaveCount(4);
      await expect(
        page.getByTestId('bank-transactions-summary-strip').getByRole('definition').first(),
      ).toHaveText('1,284 transactions');
      await expect(rows.nth(0)).toContainText('-€12,345,678.90');
      await expect(rows.nth(1)).toContainText('-CHF 12,345,678.90');
      // Each row fills its day list edge to edge (inside any border), so hover and clicks do too. On a phone the list
      // itself runs to the screen's edges.
      expect(
        await rows.evaluateAll((elements) =>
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
        ),
      ).toEqual([]);
      if (viewport.width < 640) {
        const list = await boxOf(rows.first().locator('xpath=ancestor::ul[1]'));
        expect([list.x, list.x + list.width]).toEqual([0, viewport.width]);
      }
      await expect(rows.nth(3)).toContainText('€0.00');
      await expect(rows.nth(3)).not.toContainText('-€0.00');
      await expect(
        rows
          .nth(2)
          .getByText(/Pending/)
          .filter({visible: true}),
      ).toHaveCount(1);
      await expect(rows.nth(0).getByText(/Pending/)).toHaveCount(0);
      expect(await readClippedAmounts()).toEqual([]);
      await expectNoHorizontalOverflow(page);
      for (const index of [0, 1]) {
        await rows.nth(index).getByRole('button').click();
        const inspector = page.getByTestId('bank-transaction-inspector');
        const amount = inspector.getByTestId('bank-transaction-detail-amount');
        await expect(amount).toBeVisible();
        await animationsSettled(inspector);
        const [inspectorBox, amountBox] = await Promise.all([
          boxOf(inspector),
          boxOf(amount.locator('span')),
        ]);
        expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(
          inspectorBox.x + inspectorBox.width - 16,
        );
        const overflow = await inspector.evaluate((el) => {
          const edge = el.getBoundingClientRect().right;
          return [...el.querySelectorAll('*')]
            .filter((node) => node.getBoundingClientRect().right > edge + 1)
            .map((node) => ({
              tag: node.tagName,
              text: node.textContent?.slice(0, 70),
              width: node.getBoundingClientRect().width,
              right: node.getBoundingClientRect().right,
              classes: node.className,
            }));
        });
        expect(overflow, `${viewport.width}px transaction ${index}`).toEqual([]);
        await inspector.getByRole('button', {name: 'Close transaction details'}).click();
      }
    }

    await rows.nth(3).getByRole('button').click();
    const zeroInspector = page.getByTestId('bank-transaction-inspector');
    await expect(zeroInspector.getByTestId('bank-transaction-detail-amount')).toHaveText('€0.00');

    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/transactions');
    await rows.nth(2).getByRole('button').click();
    const inspector = page.getByTestId('bank-transaction-inspector');
    const title = inspector.getByRole('heading', {name: sepaReference});
    await expect(title).toBeVisible();
    const [inspectorBox, titleBox] = await Promise.all([boxOf(inspector), boxOf(title)]);
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(inspectorBox.x + inspectorBox.width);
  });
});

test.describe('bank transactions without synced data', () => {
  test('shows the empty state for an account without transactions', async ({
    page,
    freshAccount: _account,
  }) => {
    // With no bank account there is nothing to list, so the page does not wait for the list to say so.
    let releaseList!: () => void;
    const listHeld = new Promise<void>((resolve) => (releaseList = resolve));
    await page.route('**/bank-transactions?**', async (route) => {
      await listHeld;
      await route.fallback();
    });
    try {
      await page.goto('/transactions');
      await expect(page.getByTestId('app-sidebar')).toBeVisible();

      await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
      await expect(page.getByText('Loading transactions')).toHaveCount(0);
      // A search could match nothing for other reasons, so a searched list waits for its answer.
      const connections = page.waitForResponse(/\/bank-connections$/);
      await page.goto('/transactions?search=bakery');
      await (await connections).finished();
      // The page has drawn what the connections told it once two frames have passed.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
      await expect(page.getByText('Loading transactions')).toBeAttached();
      await expect(page.getByRole('heading', {name: 'No transactions yet'})).toHaveCount(0);
      await page.goto('/transactions');
    } finally {
      releaseList();
    }
    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    await expect(
      page.getByText('Connect a bank and its transactions appear here after the first sync.'),
    ).toBeVisible();
    await page.getByRole('link', {name: 'Connect a bank'}).click();
    await expect(page).toHaveURL(/\/accounts$/);
  });
});

test.describe('bank transactions of an account without bank sync', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  test('asks for a statement file when there are no transactions yet, at 320px', async ({page}) => {
    await page.setViewportSize({width: 320, height: 700});
    await mockJson(page, '**/accounts/me', createAccount({bankSyncEnabled: false}));
    await mockJson(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
    await page.goto('/transactions');

    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    await expect(
      page.getByText('Import a statement file from your bank and its transactions appear here.'),
    ).toBeVisible();
    await expect(page.getByText(/sync|Connect/)).toHaveCount(0);
    // The bar over the page is its 48px title row and a hairline, as on every main page.
    expect((await boxOf(page.getByTestId('app-phone-header'))).height).toBe(49);
    await expectNoHorizontalOverflow(page);
    await page.getByRole('main').getByRole('button', {name: 'Import a file'}).click();
    await expect(
      page
        .getByTestId('add-data-sheet')
        .getByRole('heading', {name: 'Which bank is the file from?'}),
    ).toBeVisible();
  });
});

test.describe('bank transaction inspector on a fresh account', () => {
  test('classifies a transaction from the detail inspector', async ({
    page,
    freshAccount: _account,
  }) => {
    const transactionName = 'Example Shop';
    const target = {
      name: 'Services',
      colour: /--color-category-services/,
      icon: 'svg.lucide-handshake',
    };
    let saved: BankTransaction = createBankTransaction({
      id: CLASSIFY_TRANSACTION_ID,
      displayDescription: transactionName,
      transactionDate: '2026-09-10',
      bookingDate: '2026-09-11',
      category: null,
      categoryStatus: 'PENDING',
    });
    await page.route('**/bank-transactions?**', (route) =>
      ['fetch', 'xhr'].includes(route.request().resourceType())
        ? fulfillJson(route, {transactions: [saved], total: 1})
        : route.continue(),
    );
    await page.route(`**/bank-transactions/${CLASSIFY_TRANSACTION_ID}`, (route) =>
      fulfillJson(route, saved),
    );
    await page.route(
      `**/bank-transactions/${CLASSIFY_TRANSACTION_ID}/category-impact?**`,
      (route) => fulfillJson(route, {action: null, category: null, transactions: [], total: 0}),
    );
    await page.route(`**/bank-transactions/${CLASSIFY_TRANSACTION_ID}/category`, (route) => {
      const {category} = route.request().postDataJSON() as {category: BankTransaction['category']};
      saved = {...saved, category, categoryStatus: 'COMPLETED', categorySource: 'MANUAL'};
      return fulfillJson(route, saved);
    });

    // The rows have a Category column where the list beside the rail is wide enough.
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    await expect(page.getByTestId('app-sidebar')).toBeVisible();

    const transactionRow = page
      .getByTestId(/^bank-transaction-row-/)
      .filter({hasText: transactionName});
    const rowCategory = transactionRow.getByTestId('ledger-row-category');
    await expect(rowCategory).toBeVisible();

    await transactionRow.getByRole('button', {name: new RegExp(`^${transactionName} `)}).click();

    const inspector = page.getByTestId('bank-transaction-inspector');
    const categorySelect = inspector.getByRole('combobox', {name: 'Transaction category'});
    await expect(categorySelect).toBeVisible();
    await categorySelect.click();
    await expect(page.getByRole('option')).toHaveCount(22);
    await expect(page.getByRole('option')).toHaveText([
      'Housing and utilities',
      'Home improvement',
      'Groceries',
      'Eating out',
      'Transportation',
      'Shopping',
      'Health and fitness',
      'Personal care',
      'Entertainment',
      'Travel',
      'Services',
      'Education',
      'Insurance',
      'Loans and debt',
      'Fees',
      'Taxes and government',
      'Gifts and donations',
      'Cash withdrawal',
      'Income',
      'Refund',
      'Transfer in',
      'Transfer out',
    ]);
    await expect(page.getByRole('option').filter({has: page.locator('svg')})).toHaveCount(22);
    const targetOption = page.getByRole('option', {name: target.name, exact: true});
    await expect(
      targetOption.locator('span[aria-hidden="true"]', {has: page.locator('svg')}).first(),
    ).toHaveAttribute('style', target.colour);
    await targetOption.click();

    await expect(categorySelect).toHaveText(target.name);
    await expect(categorySelect.locator(target.icon).locator('..')).toHaveAttribute(
      'style',
      target.colour,
    );
    await expect(inspector.getByTestId('bank-transaction-category-status')).toHaveText('Manual');

    await inspector.getByRole('button', {name: 'Close transaction details'}).click();
    await expect(inspector).toBeHidden();
    await expect(rowCategory).toHaveText(target.name);
    await expect(rowCategory.locator('svg').locator('..')).toHaveAttribute('style', target.colour);
    await transactionRow.getByRole('button', {name: new RegExp(`^${transactionName} `)}).click();
    await expect(inspector).toBeVisible();
    await expect(categorySelect).toHaveText(target.name);
    await expect(inspector.getByTestId('bank-transaction-category-status')).toHaveText('Manual');
  });
});
