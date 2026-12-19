import type {Page} from '@playwright/test';

import {OWN_TRANSFER_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';
import {transactionDetails} from '../../utils/transaction-details';
import {closeTransactionFilters, openTransactionFilter} from '../../utils/transaction-filters';

const IBAN_PAIR_OUTGOING_ID = '00000000-0000-4000-8000-000000000101';
const IBAN_PAIR_INCOMING_ID = '00000000-0000-4000-8000-000000000102';
const ONE_SIDED_ID = '00000000-0000-4000-8000-000000000105';
const COINCIDENCE_OUTGOING_ID = '00000000-0000-4000-8000-000000000106';

async function openBankDetails(page: Page) {
  const inspector = transactionDetails(page);
  const disclosure = inspector.getByRole('button', {name: 'Bank details', exact: true});
  await expect(disclosure).toBeVisible();
  if ((await disclosure.getAttribute('aria-expanded')) === 'false') await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  return inspector.locator(`[id="${await disclosure.getAttribute('aria-controls')}"]`);
}

async function setOwnTransfer(page: Page, transactionId: string, marked: boolean) {
  await page.goto(`/transactions?transactionId=${transactionId}`);
  const details = transactionDetails(page);
  await openBankDetails(page);
  const change = details.getByRole('button', {
    name: marked ? 'Mark as own transfer' : 'Unmark own transfer',
  });
  if (!(await change.isVisible())) return;
  await change.click();
  await details
    .getByRole('button', {name: marked ? 'Mark as own transfer' : 'Unmark own transfer'})
    .click();
  await expect(details.getByRole('heading', {name: 'Transaction'})).toBeVisible();
}

test.describe('own transfers', () => {
  test.use({storageState: OWN_TRANSFER_USER_AUTH_FILE});

  test.beforeEach(async ({page}) => {
    for (const [id, recognized] of [
      [IBAN_PAIR_OUTGOING_ID, true],
      [IBAN_PAIR_INCOMING_ID, true],
      [COINCIDENCE_OUTGOING_ID, false],
    ] as const) {
      await setOwnTransfer(page, id, recognized);
    }
  });

  test('labels recognized transfers, links the other side and filters them', async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');

    const ibanRow = page.getByTestId(`bank-transaction-row-${IBAN_PAIR_OUTGOING_ID}`);
    const ibanCategory = ibanRow.getByTestId('ledger-row-category');
    await expect(ibanCategory).toHaveText('Own transfer');
    await expect(ibanRow.locator('svg.lucide-arrow-left-right').first()).toBeVisible();
    const coincidenceRow = page.getByTestId(`bank-transaction-row-${COINCIDENCE_OUTGOING_ID}`);
    await expect(coincidenceRow.getByTestId('ledger-row-category')).not.toContainText(
      'Own transfer',
    );

    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    const details = transactionDetails(page);
    await expect(details.getByTestId('transaction-in-totals')).toContainText('Own transfer');
    await expect(details.getByTestId('transaction-category')).toHaveCount(0);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    const otherSide = details.getByTestId('movement-counterpart');
    await expect(otherSide).toContainText('€200.00');
    await otherSide.click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${IBAN_PAIR_INCOMING_ID}`));
    await expect(details.getByTestId('transaction-amount')).toContainText('200');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await page.goto(`/transactions?transactionId=${ONE_SIDED_ID}`);
    await expect(details.getByText('Account not connected')).toBeVisible();
    await details.getByRole('button', {name: 'Close', exact: true}).click();

    await openTransactionFilter(page, 'Type');
    await page.getByRole('button', {name: 'Own transfer', exact: true}).click();
    await closeTransactionFilters(page);
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(5);
    await expect(page).toHaveURL(/OWN_TRANSFER/);
  });

  test('Bank details marks and unmarks an own transfer, and says what the other side still is', async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({width: 1440, height: 900});
    const details = transactionDetails(page);
    const rowCategory = page
      .getByTestId(`bank-transaction-row-${COINCIDENCE_OUTGOING_ID}`)
      .getByTestId('ledger-row-category');

    try {
      await page.goto(`/transactions?transactionId=${COINCIDENCE_OUTGOING_ID}`);
      await expect(details.getByTestId('transaction-category')).toBeVisible();
      await expect(rowCategory).not.toContainText('Own transfer');
      await setOwnTransfer(page, COINCIDENCE_OUTGOING_ID, true);
      await expect(
        page.getByText('Marked as own transfer. It no longer counts toward income or spending.'),
      ).toBeVisible();
      await expect(await openBankDetails(page)).toContainText('Marked by you');
      await expect(details.getByTestId('transaction-category')).toHaveCount(0);
      await expect(details.getByTestId('transaction-in-totals')).toContainText('Own transfer');
      await expect(rowCategory).toHaveText('Own transfer');

      await setOwnTransfer(page, COINCIDENCE_OUTGOING_ID, false);
      await expect(
        page.getByText('Unmarked. It counts toward income or spending again.'),
      ).toBeVisible();
      await expect(details.getByTestId('transaction-category')).toBeVisible();
      await expect(rowCategory).not.toContainText('Own transfer');

      await setOwnTransfer(page, IBAN_PAIR_OUTGOING_ID, false);
      await expect(
        page.getByText(
          'Unmarked. The other side is still an own transfer. Unmark it too if neither is.',
        ),
      ).toBeVisible();
      await page.goto(`/transactions?transactionId=${IBAN_PAIR_INCOMING_ID}`);
      await expect(await openBankDetails(page)).toContainText('Matched by account holder name');
      await expect(details.getByText('Account not connected')).toBeVisible();

      await setOwnTransfer(page, IBAN_PAIR_OUTGOING_ID, true);
      await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
      await page.goto(`/transactions?transactionId=${IBAN_PAIR_INCOMING_ID}`);
      await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    } finally {
      for (const id of [COINCIDENCE_OUTGOING_ID, IBAN_PAIR_OUTGOING_ID])
        await page.request.patch(`${API_URL}/bank-transactions/${id}/own-transfer`, {
          data: {override: null},
          headers: APP_ORIGIN_HEADERS,
        });
    }
  });

  test('shows own transfers on mobile', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ONE_SIDED_ID}`);
    const details = transactionDetails(page);
    const oneSided = details.getByText('Account not connected');
    await expect(oneSided).toBeVisible();
    await expect
      .poll(() => oneSided.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    expect((await boxOf(details)).width).toBeLessThanOrEqual(393);
    await page.keyboard.press('Escape');
    await expect(
      page
        .getByTestId(`bank-transaction-row-${IBAN_PAIR_OUTGOING_ID}`)
        .getByTestId('ledger-row-meta'),
    ).toContainText('Own transfer');
  });
});
