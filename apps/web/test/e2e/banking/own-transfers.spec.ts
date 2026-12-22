import type {Page} from '@playwright/test';
import type {
  BankTransactionOwnTransferUpdate,
  OwnTransferOverride,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  filterPanel,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {openBankDetails, setOwnTransfer} from '../../utils/transaction-details';

const HOLDER = 'Jane Example';
const TRAVEL_IBAN = 'GB82WEST12345698765432';

const IBAN_PAIR_OUTGOING = 'Online banking transfer to Travel';
const COINCIDENCE_OUTGOING = 'Sam Friend';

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

    const ibanRow = transactionRow(page, IBAN_PAIR_OUTGOING);
    await expect(ibanRow.line).toHaveText('Own transfer');
    await expect(ibanRow.tile.locator('svg.lucide-arrow-left-right')).toBeVisible();
    await expect(ibanRow.categoryMark.locator('svg.lucide-arrow-left-right')).toBeVisible();
    expect(await boxOf(ibanRow.categoryMark)).toMatchObject({width: 23, height: 23});
    await expect(transactionRow(page, COINCIDENCE_OUTGOING).line).not.toContainText('Own transfer');

    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    const details = transactionDetails(page);
    await expect(details.field('Type')).toContainText('Own transfer');
    await expect(details.inTotals).toContainText('Own transfer');
    await expect(details.category).toHaveCount(0);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await expect(details.otherSide).toContainText('€200.00');
    await details.otherSide.click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${ids.ibanPairIncoming}`));
    await expect(details.amount).toContainText('200');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await page.goto(`/transactions?transactionId=${ids.oneSided}`);
    await expect(details.field('Other side')).toContainText('Account not connected');
    await expect(details.otherSide).toHaveCount(0);
    await details.close.click();

    await filterPanel(page).open('Type');
    await filterPanel(page).choice('Own transfer').click();
    await filterPanel(page).close();
    await expect(transactionList(page).rows).toHaveCount(5);
    await expect(page).toHaveURL(/OWN_TRANSFER/);
  });

  const setOverride = async (page: Page, id: string, override: OwnTransferOverride) => {
    const response = await page.request.patch(`${API_URL}/bank-transactions/${id}/own-transfer`, {
      data: {override} satisfies BankTransactionOwnTransferUpdate,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(response.status()).toBe(200);
  };

  const openTransfer = async (page: Page, id: string) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?transactionId=${id}`);
    return {
      details: transactionDetails(page),
      coincidenceRow: transactionRow(page, COINCIDENCE_OUTGOING).line,
    };
  };

  test('Mark as own transfer in the bank details takes a payment out of spending', async ({
    page,
  }) => {
    const {details, coincidenceRow} = await openTransfer(page, ids.coincidenceOutgoing);
    await expect(details.category).toBeVisible();
    await expect(details.inTotals).toContainText('Spending');
    await expect(coincidenceRow).not.toContainText('Own transfer');

    await setOwnTransfer(page, 'Mark as');
    await expect(
      page.getByText('Marked as own transfer. It no longer counts toward income or spending.'),
    ).toBeVisible();
    await expect(details.field('Type')).toContainText('Own transfer');
    await expect(details.inTotals).toContainText('Own transfer');
    await expect(details.category).toHaveCount(0);
    await expect(await openBankDetails(page)).toContainText('Marked by you');
    await expect(coincidenceRow).toHaveText('Own transfer');
  });

  test('a refused own-transfer change says so once under its button, and Try again saves it without waiting for the list', async ({
    page,
  }) => {
    const {details} = await openTransfer(page, ids.coincidenceOutgoing);
    await errorReply(page, '**/own-transfer', {
      body: {statusCode: 500, message: 'Internal server error'},
      times: 1,
    });
    await (await openBankDetails(page)).getByRole('button', {name: 'Mark as own transfer'}).click();
    await details.button('Mark as own transfer').click();
    await expect(details.root.getByRole('alert')).toHaveText(
      "Couldn't save the own-transfer setting.",
    );
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    const release = await holdRequests(page, /\/bank-transactions\?/);
    try {
      await details.button('Try again').click();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(details.step).toHaveText('Transaction');
      await expect(details.field('Type')).toContainText('Own transfer');
    } finally {
      release();
    }
  });

  test('Unmark own transfer counts a payment marked by hand toward income or spending again', async ({
    page,
  }) => {
    await setOverride(page, ids.coincidenceOutgoing, 'MARKED');
    const {details, coincidenceRow} = await openTransfer(page, ids.coincidenceOutgoing);
    await expect(coincidenceRow).toHaveText('Own transfer');

    await setOwnTransfer(page, 'Unmark');
    await expect(
      page.getByText('Unmarked. It counts toward income or spending again.'),
    ).toBeVisible();
    await expect(details.category).toBeVisible();
    await expect(details.inTotals).toContainText('Spending');
    await expect(coincidenceRow).not.toContainText('Own transfer');
  });

  test('unmarking one side of a recognized transfer says the other side still is one', async ({
    page,
  }) => {
    const {details} = await openTransfer(page, ids.ibanPairOutgoing);
    await setOwnTransfer(page, 'Unmark');
    await expect(
      page.getByText(
        'Unmarked. The other side is still an own transfer. Unmark it too if neither is.',
      ),
    ).toBeVisible();

    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expect(await openBankDetails(page)).toContainText('Matched by account holder name');
    await expect(details.field('Other side')).toContainText('Account not connected');
  });

  test('marking an unmarked side of a recognized transfer again matches both sides by IBAN', async ({
    page,
  }) => {
    await setOverride(page, ids.ibanPairOutgoing, 'UNMARKED');
    await openTransfer(page, ids.ibanPairOutgoing);
    await setOwnTransfer(page, 'Mark as');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
  });

  test('shows own transfers on a phone', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ids.oneSided}`);
    const details = transactionDetails(page);
    const oneSided = details.root.getByText('Account not connected');
    await expect(oneSided).toBeVisible();
    await expect
      .poll(() => oneSided.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    expect((await boxOf(details.root)).width).toBeLessThanOrEqual(393);
    await page.keyboard.press('Escape');
    await expect(transactionRow(page, IBAN_PAIR_OUTGOING).line).toContainText('Own transfer');
  });
});
