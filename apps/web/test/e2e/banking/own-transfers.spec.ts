import type {Page} from '@playwright/test';

import {OWN_TRANSFER_USER_AUTH_FILE} from '../../constants/auth.constants';
import {expect, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';
import {openTransactionFilter} from '../../utils/transaction-filters';

// Synthetic transactions seeded by the API's own-transfer seed (scripts/seed-data/seed-own-transfer-data.ts).
const IBAN_PAIR_OUTGOING_ID = '00000000-0000-4000-8000-000000000101';
const IBAN_PAIR_INCOMING_ID = '00000000-0000-4000-8000-000000000102';
const ONE_SIDED_ID = '00000000-0000-4000-8000-000000000105';
const COINCIDENCE_OUTGOING_ID = '00000000-0000-4000-8000-000000000106';

async function openBankDetails(page: Page) {
  const inspector = page.getByTestId('bank-transaction-inspector');
  const disclosure = inspector.getByRole('button', {name: 'Bank details', exact: true});
  await expect(disclosure).toBeVisible();
  if ((await disclosure.getAttribute('aria-expanded')) === 'false') await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  return inspector.locator(`[id="${await disclosure.getAttribute('aria-controls')}"]`);
}

const ownTransferSetting = (page: Page) =>
  page.getByTestId('bank-transaction-inspector').getByTestId('own-transfer-setting');

/** Clears an override left by an earlier failed attempt, so every test starts from the seed. */
async function restoreAutomaticRecognition(page: Page, transactionId: string) {
  await page.goto(`/transactions?transactionId=${transactionId}`);
  const setting = ownTransferSetting(page);
  await expect(setting).toContainText(/Recognized by Wisp\.|Turn on to keep it out|by you\./);
  // Each of these rows is one Wisp decides the other way than a choice left on it, so the way back is on offer.
  if (await setting.getByText(/by you\./).isVisible()) {
    await setting.getByRole('button', {name: 'Let Wisp decide'}).click();
    await expect(setting).not.toContainText('by you.');
  }
}

test.describe('own transfers', () => {
  test.use({storageState: OWN_TRANSFER_USER_AUTH_FILE});

  test.beforeEach(async ({page}) => {
    for (const id of [IBAN_PAIR_OUTGOING_ID, IBAN_PAIR_INCOMING_ID, COINCIDENCE_OUTGOING_ID]) {
      await restoreAutomaticRecognition(page, id);
    }
  });

  test('labels recognized transfers, links the other side and filters them', async ({page}) => {
    // The rows have a Category column where the list beside the rail is wide enough.
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');

    const ibanRow = page.getByTestId(`bank-transaction-row-${IBAN_PAIR_OUTGOING_ID}`);
    const ibanCategory = ibanRow.getByTestId('ledger-row-category');
    await expect(ibanCategory).toHaveText('Own transfer');
    const activityTile = ibanCategory.locator('svg.lucide-refresh-cw').locator('..');
    expect(await boxOf(activityTile)).toMatchObject({width: 16, height: 16});
    const coincidenceRow = page.getByTestId(`bank-transaction-row-${COINCIDENCE_OUTGOING_ID}`);
    await expect(coincidenceRow.getByTestId('ledger-row-category')).not.toContainText(
      'Own transfer',
    );

    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    const inspector = page.getByTestId('bank-transaction-inspector');
    const movement = inspector.getByRole('region', {name: 'Internal movement'});
    await expect(movement.getByRole('heading', {name: 'Own transfer'})).toBeVisible();
    await expect(movement).toContainText('Excluded from income and spending');
    await expect(inspector.getByRole('combobox', {name: 'Transaction category'})).toHaveCount(0);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    const counterpartCard = movement.getByTestId('movement-counterpart');
    await expect(counterpartCard).toHaveAccessibleName(/€200\.00/);
    await expect
      .poll(() => counterpartCard.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    await counterpartCard.click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${IBAN_PAIR_INCOMING_ID}`));
    await expect(inspector.getByTestId('bank-transaction-detail-amount')).toContainText('200');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await page.goto(`/transactions?transactionId=${ONE_SIDED_ID}`);
    await expect(movement).toContainText('Account not connected');
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();

    await openTransactionFilter(page, 'Cash flow');
    await page.getByRole('option', {name: 'Own transfer', exact: true}).click();
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(5);
    await expect(page).toHaveURL(/OWN_TRANSFER/);
  });

  test('a switch in the details marks and unmarks an own transfer, and Let Wisp decide hands it back', async ({
    page,
  }) => {
    // Several saves, each refetching the affected transactions.
    test.slow();
    await page.setViewportSize({width: 1440, height: 900});
    // Every step ends on automatic recognition, so the test is retry-safe and leaves the seed as-is.
    await page.goto(`/transactions?transactionId=${COINCIDENCE_OUTGOING_ID}`);
    const inspector = page.getByTestId('bank-transaction-inspector');
    const setting = ownTransferSetting(page);
    const toggle = setting.getByRole('switch', {name: 'Own transfer'});
    const handBack = setting.getByRole('button', {name: 'Let Wisp decide'});
    const rowCategory = page
      .getByTestId(`bank-transaction-row-${COINCIDENCE_OUTGOING_ID}`)
      .getByTestId('ledger-row-category');
    const movement = inspector.getByRole('region', {name: 'Internal movement'});
    const category = inspector.getByRole('combobox', {name: 'Transaction category'});

    // The amount leads, then the facts as label and value rows.
    const amount = inspector.getByTestId('bank-transaction-detail-amount');
    const heading = inspector.getByRole('heading', {level: 2});
    await expect(amount).toBeVisible();
    expect((await boxOf(amount)).y).toBeLessThan((await boxOf(heading)).y);
    const properties = inspector.getByTestId('transaction-properties');
    await expect(properties.getByRole('term')).toContainText([
      'Category',
      'Paid from',
      'Date',
      'Type',
      'Note',
      'Tags',
    ]);
    await expect(inspector.getByRole('switch', {name: 'Leave out of totals'})).toBeVisible();
    await expect(inspector.getByRole('switch', {name: 'Own transfer'})).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(setting).toContainText('Turn on to keep it out of income and spending.');
    await expect(handBack).toHaveCount(0);
    await expect(rowCategory).not.toContainText('Own transfer');

    // The whole row flips the switch, not only the switch itself.
    await setting.click({position: {x: 8, y: 8}});
    await expect(toggle).toBeChecked();
    await expect(setting).toContainText('Marked by you.');
    await expect(await openBankDetails(page)).toContainText('Marked by you');
    await expect(movement).toContainText('Excluded from income and spending');
    await expect(category).toHaveCount(0);
    await expect(properties.getByRole('term')).toContainText(['Date', 'Type', 'Note', 'Tags']);
    await expect(inspector.getByRole('switch', {name: 'Leave out of totals'})).toBeVisible();
    await expect(inspector.getByRole('switch', {name: 'Own transfer'})).toBeVisible();
    await expect(rowCategory).toHaveText('Own transfer');

    await handBack.click();
    await expect(toggle).not.toBeChecked();
    await expect(setting).toContainText('Turn on to keep it out of income and spending.');
    await expect(handBack).toHaveCount(0);
    await expect(category).toBeVisible();
    await expect(movement).toHaveCount(0);
    await expect(rowCategory).not.toContainText('Own transfer');

    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    await expect(toggle).toBeChecked();
    await expect(setting).toContainText('Recognized by Wisp.');
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(setting).toContainText('Unmarked by you.');
    await expect(
      page.getByText(
        'Unmarked. The other side is still an own transfer. Unmark it too if neither is.',
      ),
    ).toBeVisible();

    await page.goto(`/transactions?transactionId=${IBAN_PAIR_INCOMING_ID}`);
    await expect(await openBankDetails(page)).toContainText('Matched by account holder name');
    await expect(inspector.getByRole('region', {name: 'Internal movement'})).toContainText(
      'Account not connected',
    );

    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    await handBack.click();
    await expect(toggle).toBeChecked();
    await expect(setting).toContainText('Recognized by Wisp.');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
  });

  test('shows own transfers on mobile', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${IBAN_PAIR_OUTGOING_ID}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ONE_SIDED_ID}`);
    const movement = page.getByRole('region', {name: 'Internal movement'});
    const oneSided = movement.getByText('Account not connected');
    await expect(oneSided).toBeVisible();
    await expect
      .poll(() => oneSided.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    expect((await boxOf(movement)).width).toBeLessThanOrEqual(393);
    await page.keyboard.press('Escape');
    await expect(
      page
        .getByTestId(`bank-transaction-row-${IBAN_PAIR_OUTGOING_ID}`)
        .getByTestId('ledger-row-meta'),
    ).toContainText('Own transfer');
  });
});
