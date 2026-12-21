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
import {boxOf} from '../../utils/layout';

const HOLDER = 'Jane Example';
const TRAVEL_IBAN = 'GB82WEST12345698765432';

const IBAN_PAIR_OUTGOING = 'Online banking transfer to Travel';
const COINCIDENCE_OUTGOING = 'Sam Friend';

async function openBankDetails(page: Page) {
  const inspector = transactionDetails(page).root;
  const disclosure = transactionDetails(page).bankDetails;
  await expect(disclosure).toBeVisible();
  if ((await disclosure.getAttribute('aria-expanded')) === 'false') await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  return inspector.locator(`[id="${await disclosure.getAttribute('aria-controls')}"]`);
}

const ownTransferSetting = (page: Page) =>
  transactionDetails(page)
    .root.locator('div')
    .filter({has: page.getByRole('switch', {name: 'Own transfer'})})
    .last();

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
    const inspector = transactionDetails(page).root;
    const movement = inspector.getByRole('region', {name: 'Internal movement'});
    await expect(movement.getByRole('heading', {name: 'Own transfer'})).toBeVisible();
    await expect(movement).toContainText('Excluded from income and spending');
    await expect(inspector.getByRole('combobox', {name: 'Transaction category'})).toHaveCount(0);
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    const counterpartCard = transactionDetails(page).otherSide;
    await expect(counterpartCard).toHaveAccessibleName(/€200\.00/);
    await expect
      .poll(() => counterpartCard.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    await counterpartCard.click();
    await expect(page).toHaveURL(new RegExp(`transactionId=${ids.ibanPairIncoming}`));
    await expect(transactionDetails(page).amount).toContainText('200');
    await expect(await openBankDetails(page)).toContainText('Matched by IBAN');

    await page.goto(`/transactions?transactionId=${ids.oneSided}`);
    await expect(movement).toContainText('Account not connected');
    await inspector.getByRole('button', {name: 'Close transaction details'}).click();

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

  const openOwnTransferSwitch = async (page: Page, id: string) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`/transactions?transactionId=${id}`);
    const inspector = transactionDetails(page).root;
    const setting = ownTransferSetting(page);
    return {
      inspector,
      setting,
      toggle: setting.getByRole('switch', {name: 'Own transfer'}),
      leaveOut: inspector.getByRole('switch', {name: 'Leave out of totals'}),
      coincidenceRow: transactionRow(page, COINCIDENCE_OUTGOING).line,
      movement: inspector.getByRole('region', {name: 'Internal movement'}),
      category: inspector.getByRole('combobox', {name: 'Transaction category'}),
    };
  };

  test('a one-line switch in the details marks a payment as an own transfer', async ({page}) => {
    const {inspector, setting, toggle, leaveOut, coincidenceRow, movement, category} =
      await openOwnTransferSwitch(page, ids.coincidenceOutgoing);
    const amount = transactionDetails(page).amount;
    const heading = inspector.getByRole('heading', {level: 2});
    await expect(amount).toBeVisible();
    expect((await boxOf(amount)).y).toBeLessThan((await boxOf(heading)).y);
    const properties = inspector
      .locator('dl')
      .filter({has: page.getByRole('term').getByText('Date', {exact: true})})
      .locator('xpath=..');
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
    await expect(coincidenceRow).not.toContainText('Own transfer');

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
    await expect(coincidenceRow).toHaveText('Own transfer');
  });

  test('the switch unmarks a payment marked by hand, which counts toward income or spending again', async ({
    page,
  }) => {
    await setOverride(page, ids.coincidenceOutgoing, 'MARKED');
    const {toggle, leaveOut, coincidenceRow, movement, category} = await openOwnTransferSwitch(
      page,
      ids.coincidenceOutgoing,
    );
    await expect(toggle).toBeChecked();
    await expect(coincidenceRow).toHaveText('Own transfer');

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText('Unmarked. It counts toward income or spending again.'),
    ).toBeVisible();
    await expect(category).toBeVisible();
    await expect(movement).toHaveCount(0);
    await expect(leaveOut).toBeVisible();
    await expect(coincidenceRow).not.toContainText('Own transfer');
  });

  test('unmarking one side of a recognized transfer says the other side still is one', async ({
    page,
  }) => {
    const {inspector, setting, toggle} = await openOwnTransferSwitch(page, ids.ibanPairOutgoing);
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
  });

  test('marking an unmarked side of a recognized transfer again matches both sides by IBAN', async ({
    page,
  }) => {
    await setOverride(page, ids.ibanPairOutgoing, 'UNMARKED');
    const {toggle} = await openOwnTransferSwitch(page, ids.ibanPairOutgoing);
    await expect(toggle).not.toBeChecked();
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
    await expect(transactionRow(page, IBAN_PAIR_OUTGOING).line).toContainText('Own transfer');
  });
});
