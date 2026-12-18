import type {Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {expect, test} from '../../fixtures';
import {boxOf} from '../../utils/layout';
import {openTransactionFilter} from '../../utils/transaction-filters';

const HOLDER = 'Jane Example';
const TRAVEL_IBAN = 'GB82WEST12345698765432';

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

async function createOwnTransfers(
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const main = await bankData({
    accounts: [
      {
        name: HOLDER,
        transactions: [
          {
            amount: '-200.00',
            bookingDate: '2026-08-24',
            description: 'Online banking transfer to Travel',
            counterpartyIban: TRAVEL_IBAN,
          },
          {
            amount: '50.00',
            bookingDate: '2026-08-21',
            description: `SEPA Overboeking Naam: ${HOLDER} Omschrijving: back from Travel`,
            counterpartyName: HOLDER,
          },
          {
            amount: '-25.00',
            bookingDate: '2026-08-18',
            description: 'SEPA Overboeking Naam: Sam Friend Omschrijving: Birthday gift',
            counterpartyName: 'Sam Friend',
          },
        ],
      },
    ],
  });
  const travel = await bankData({
    accounts: [
      {
        name: HOLDER,
        iban: TRAVEL_IBAN,
        transactions: [
          {amount: '200.00', bookingDate: '2026-08-25', description: `Payment from ${HOLDER}`},
          {amount: '-50.00', bookingDate: '2026-08-21', description: `To ${HOLDER}`},
          {amount: '300.00', bookingDate: '2026-08-19', description: `Payment from ${HOLDER}`},
          {amount: '25.00', bookingDate: '2026-08-18', description: 'Payment from Sam Friend'},
        ],
      },
    ],
  });
  const [ibanPairOutgoing, , coincidenceOutgoing] = main.bankAccounts[0].transactionIds;
  const [ibanPairIncoming, , oneSided] = travel.bankAccounts[0].transactionIds;
  return {ibanPairOutgoing, ibanPairIncoming, oneSided, coincidenceOutgoing};
}

test.describe('own transfers', () => {
  let ids: Awaited<ReturnType<typeof createOwnTransfers>>;

  test.beforeEach(async ({bankData}) => {
    ids = await createOwnTransfers(bankData);
  });

  test('labels recognized transfers, links the other side and filters them', async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');

    const ibanRow = page.getByTestId(`bank-transaction-row-${ids.ibanPairOutgoing}`);
    const ibanCategory = ibanRow.getByTestId('ledger-row-category');
    await expect(ibanCategory).toHaveText('Own transfer');
    const activityTile = ibanCategory.locator('svg.lucide-refresh-cw').locator('..');
    expect(await boxOf(activityTile)).toMatchObject({width: 16, height: 16});
    const coincidenceRow = page.getByTestId(`bank-transaction-row-${ids.coincidenceOutgoing}`);
    await expect(coincidenceRow.getByTestId('ledger-row-category')).not.toContainText(
      'Own transfer',
    );

    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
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
    await expect(page).toHaveURL(new RegExp(`transactionId=${ids.ibanPairIncoming}`));
    await expect(inspector.getByTestId('bank-transaction-detail-amount')).toContainText('200');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await page.goto(`/transactions?transactionId=${ids.oneSided}`);
    await expect(movement).toContainText('Account not connected');
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();

    await openTransactionFilter(page, 'Cash flow');
    await page.getByRole('option', {name: 'Own transfer', exact: true}).click();
    await expect(page.getByTestId(/^bank-transaction-row-/)).toHaveCount(5);
    await expect(page).toHaveURL(/OWN_TRANSFER/);
  });

  test('a one-line switch in the details marks and unmarks an own transfer', async ({page}) => {
    test.slow();
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?transactionId=${ids.coincidenceOutgoing}`);
    const inspector = page.getByTestId('bank-transaction-inspector');
    const setting = ownTransferSetting(page);
    const toggle = setting.getByRole('switch', {name: 'Own transfer'});
    const leaveOut = inspector.getByRole('switch', {name: 'Leave out of totals'});
    const rowCategory = page
      .getByTestId(`bank-transaction-row-${ids.coincidenceOutgoing}`)
      .getByTestId('ledger-row-category');
    const movement = inspector.getByRole('region', {name: 'Internal movement'});
    const category = inspector.getByRole('combobox', {name: 'Transaction category'});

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
    await expect(leaveOut).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(setting).toHaveText('Own transfer');
    await expect(rowCategory).not.toContainText('Own transfer');

    await setting.click({position: {x: 8, y: 8}});
    await expect(toggle).toBeChecked();
    await expect(
      page.getByText('Marked as own transfer. It no longer counts toward income or spending.'),
    ).toBeVisible();
    await expect(setting).toHaveText('Own transfer');
    await expect(await openBankDetails(page)).toContainText('Marked by you');
    await expect(movement).toContainText('Excluded from income and spending');
    await expect(category).toHaveCount(0);
    await expect(properties.getByRole('term')).toContainText(['Date', 'Type', 'Note', 'Tags']);
    await expect(leaveOut).toHaveCount(0);
    await expect(rowCategory).toHaveText('Own transfer');

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText('Unmarked. It counts toward income or spending again.'),
    ).toBeVisible();
    await expect(category).toBeVisible();
    await expect(movement).toHaveCount(0);
    await expect(leaveOut).toBeVisible();
    await expect(rowCategory).not.toContainText('Own transfer');

    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    await expect(toggle).toBeChecked();
    await expect(setting).toHaveText('Own transfer');
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText(
        'Unmarked. The other side is still an own transfer. Unmark it too if neither is.',
      ),
    ).toBeVisible();

    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expect(await openBankDetails(page)).toContainText('Matched by account holder name');
    await expect(inspector.getByRole('region', {name: 'Internal movement'})).toContainText(
      'Account not connected',
    );

    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
  });

  test('shows own transfers on mobile', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ids.oneSided}`);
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
        .getByTestId(`bank-transaction-row-${ids.ibanPairOutgoing}`)
        .getByTestId('ledger-row-meta'),
    ).toContainText('Own transfer');
  });
});
