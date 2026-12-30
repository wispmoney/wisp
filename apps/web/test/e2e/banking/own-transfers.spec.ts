import type {Locator, Page} from '@playwright/test';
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
import {allOf, animationsSettled, boxOf, layoutShifts, watchPlaces} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {setInTotals} from '../../utils/transaction-details';

const OTHER_SIDE_MARKED =
  "The other side is still an own transfer. If it isn't one, change it there too.";
const LEFT_OUT = 'Left outStays in your list, not counted';
const BETWEEN = 'Own transferBetween your accounts, not counted';
const NOT_SAVED = "Couldn't save how this transaction counts.";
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

async function expectLinesUnbroken(page: Page, choices: Locator) {
  for (const width of [390, 360]) {
    await page.setViewportSize({width, height: 844});
    await expect
      .poll(
        () =>
          choices.evaluateAll((all) =>
            all.flatMap((choice) => {
              const texts = document.createTreeWalker(choice, NodeFilter.SHOW_TEXT);
              const broken: (string | null)[] = [];
              while (texts.nextNode()) {
                const range = document.createRange();
                range.selectNodeContents(texts.currentNode);
                const tops = [...range.getClientRects()].map(({top}) => Math.round(top));
                if (new Set(tops).size > 1) broken.push(texts.currentNode.textContent);
              }
              return broken;
            }),
          ),
        `lines that break at ${width}px`,
      )
      .toEqual([]);
  }
}

async function expectOwnTransferBecause(page: Page, reason: string) {
  const {inTotals, totalsChoice} = transactionDetails(page);
  await inTotals.click();
  await expect(totalsChoice('Own transfer')).toHaveAttribute('aria-pressed', 'true');
  await expect(totalsChoice('Own transfer')).toContainText(reason);
}

test.describe('own transfers', () => {
  let ids: Awaited<ReturnType<typeof createOwnTransfers>>;

  test.beforeEach(async ({bankData}) => {
    ids = await createOwnTransfers(bankData);
  });

  test('labels recognized transfers and links the other side', async ({page}) => {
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
    await expect(details.inTotals).toHaveText('TypeOwn transfer');
    await expect(details.inTotals.locator('svg.lucide-arrow-left-right')).toBeVisible();
    await expect(details.root.getByText('In totals', {exact: true})).toHaveCount(0);
    await expect(details.category).toHaveCount(0);
    await expectOwnTransferBecause(page, 'Matched by IBAN');
    await details.back.click();

    await expect(details.otherSide).toContainText('€200.00');
    await details.otherSide.click();
    await expect(page).toHaveURL(new RegExp(`open=transaction.${ids.ibanPairIncoming}`));
    await expect(details.amount).toContainText('200');
    await expectOwnTransferBecause(page, 'Matched by IBAN');
  });

  test('a transfer whose other account is not connected says so, and the Type filter lists every own transfer', async ({
    page,
  }) => {
    const details = transactionDetails(page);
    await page.setViewportSize({width: 1440, height: 900});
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

  test('Own transfer in the In totals list takes a payment out of spending', async ({page}) => {
    const {details, coincidenceRow} = await openTransfer(page, ids.coincidenceOutgoing);
    await expect(details.category).toBeVisible();
    await expect(details.inTotals).toContainText('Spending');
    await expect(coincidenceRow).not.toContainText('Own transfer');

    await setInTotals(page, 'Own transfer');
    await expect(details.field('Type')).toContainText('Own transfer');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await expect(details.category).toHaveCount(0);
    await expect(coincidenceRow).toHaveText('Own transfer');
    await details.inTotals.click();
    await expect(details.totalsChoice('Own transfer')).toHaveAttribute('aria-pressed', 'true');
    await expect(details.totalsChoice('Own transfer')).toHaveText(BETWEEN);
    await expectLinesUnbroken(page, details.totalsChoices);
  });

  test('a refused own transfer says so once on its choice, and pressing it again saves it without waiting for the list', async ({
    page,
  }) => {
    const {details} = await openTransfer(page, ids.coincidenceOutgoing);
    await errorReply(page, '**/own-transfer', {
      body: {statusCode: 500, message: 'Internal server error'},
      times: 1,
    });
    await page.setViewportSize({width: 320, height: 844});
    await details.inTotals.click();
    await expect(details.totalsChoices).toHaveCount(3);
    await animationsSettled(details.root);
    const place = () => boxOf(details.totalsChoice('Own transfer'));
    const before = await place();
    await details.totalsChoice('Own transfer').click();
    await expect(details.root.getByRole('alert')).toHaveText(NOT_SAVED);
    expect(layoutShifts(before, await place())).toEqual([]);
    await expect(details.totalsChoice('Spending')).toHaveAttribute('aria-pressed', 'true');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    const release = await holdRequests(page, /\/bank-transactions\?/);
    try {
      await details.button(/Couldn't save\s· Try again$/).click();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(details.step).toHaveText('Transaction');
      await expect(details.field('Type')).toContainText('Own transfer');
    } finally {
      release();
    }
  });

  test('Spending counts a payment marked by hand as an own transfer again', async ({page}) => {
    await setOverride(page, ids.coincidenceOutgoing, 'MARKED');
    const {details, coincidenceRow} = await openTransfer(page, ids.coincidenceOutgoing);
    await expect(coincidenceRow).toHaveText('Own transfer');

    await setInTotals(page, 'Spending');
    await expect(details.category).toBeVisible();
    await expect(coincidenceRow).not.toContainText('Own transfer');
  });

  test('counting one side of a recognized transfer as spending says the other side still is an own transfer', async ({
    page,
  }) => {
    const {details} = await openTransfer(page, ids.ibanPairOutgoing);
    await setInTotals(page, 'Spending');
    await expect(details.category).toBeVisible();
    await expect(details.message).toHaveText(OTHER_SIDE_MARKED);

    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expect(details.field('Other side')).toContainText('Account not connected');
    await expectOwnTransferBecause(page, 'Matched by account holder name');
  });

  test('an own transfer whose reply was lost shows as stored, with the note about the other side only while that side still is one', async ({
    page,
  }) => {
    const {details} = await openTransfer(page, ids.ibanPairOutgoing);
    await expect(details.inTotals).toContainText('Own transfer');
    const lost = await holdRequests(page, '**/own-transfer', {
      serverFirst: true,
      then: (route) => route.abort(),
    });
    lost();
    await setInTotals(page, 'Spending');
    await expect(details.message).toHaveText(OTHER_SIDE_MARKED);
    await setInTotals(page, 'Own transfer');
    await expect(details.message).toHaveCount(0);
    expect(lost.held).toHaveLength(2);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('marking an unmarked side of a recognized transfer again matches both sides by IBAN', async ({
    page,
  }) => {
    await setOverride(page, ids.ibanPairOutgoing, 'UNMARKED');
    await openTransfer(page, ids.ibanPairOutgoing);
    await setInTotals(page, 'Own transfer');
    await expectOwnTransferBecause(page, 'Matched by IBAN');
    await page.goto(`/transactions?transactionId=${ids.ibanPairIncoming}`);
    await expectOwnTransferBecause(page, 'Matched by IBAN');
  });

  test('shows own transfers on a phone', async ({page}) => {
    await page.setViewportSize({width: 393, height: 852});
    await page.goto(`/transactions?transactionId=${ids.ibanPairOutgoing}`);
    await expectOwnTransferBecause(page, 'Matched by IBAN');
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

  test('a transaction that is left out and an own transfer counts as one choice at a time, saving the own transfer first', async ({
    page,
  }) => {
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH')
        saves.push(`${new URL(request.url()).pathname.split('/').pop()} ${request.postData()}`);
    });
    const {details, coincidenceRow} = await openTransfer(page, ids.coincidenceOutgoing);
    await details.inTotals.click();
    await expect(details.totalsChoices).toHaveText([
      'SpendingAdded to your spending',
      BETWEEN,
      LEFT_OUT,
    ]);
    await details.back.click();
    await setInTotals(page, 'Left out');
    await expect(coincidenceRow).toContainText('Left out');
    await setInTotals(page, 'Own transfer');
    await expect(details.category).toHaveCount(0);
    await expect(details.inTotals).toBeFocused();
    await expect(coincidenceRow).toHaveText('Own transfer');
    await setInTotals(page, 'Left out');
    await setInTotals(page, 'Spending');
    await expect(details.category).toBeVisible();
    await expect(details.inTotals).toBeFocused();
    expect(saves).toEqual([
      'left-out-of-totals {"leftOutOfTotals":true}',
      'own-transfer {"override":"MARKED"}',
      'left-out-of-totals {"leftOutOfTotals":false}',
      'left-out-of-totals {"leftOutOfTotals":true}',
      'own-transfer {"override":"UNMARKED"}',
      'left-out-of-totals {"leftOutOfTotals":false}',
    ]);
  });

  for (const width of [390, 1440])
    test(`at ${width}px, when only the second of two saves is refused, the list ticks what is stored with nothing moving, and choosing again saves the rest`, async ({
      page,
    }) => {
      const {details} = await openTransfer(page, ids.ibanPairOutgoing);
      await page.setViewportSize({width, height: 900});
      await setInTotals(page, 'Left out');
      await errorReply(page, '**/left-out-of-totals', {
        body: {statusCode: 500, message: 'Internal server error'},
        times: 1,
      });
      const second = await holdRequests(page, '**/left-out-of-totals', {times: 1});
      await details.inTotals.click();
      const transfer = details.totalsChoice('Own transfer');
      const spending = details.totalsChoice('Spending');
      await expect(transfer).toContainText('Matched by IBAN');
      await animationsSettled(details.root);
      const places = await watchPlaces(details.root, details.totalsChoices);
      try {
        await spending.click();
        await expect.poll(() => second.held.length).toBe(1);
        await expect(spending).toContainText('Saving…');
        await expect(transfer).toContainText('Matched by IBAN');
        await expect(details.totalsChoice('Left out')).toHaveAttribute('aria-pressed', 'true');
      } finally {
        second();
      }
      await expect(spending).toContainText("Couldn't save · Try again");
      await expect(details.totalsChoice('Left out')).toHaveAttribute('aria-pressed', 'true');
      expect(await places()).toHaveLength(1);

      await details.back.click();
      await expect(details.inTotals).toContainText('Left out');
      await expect(details.message).toHaveText(OTHER_SIDE_MARKED);
      await setInTotals(page, 'Spending');
      await expect(details.category).toBeVisible();
      await expect(details.message).toHaveText(OTHER_SIDE_MARKED);
    });

  for (const {label, amount, category, line} of [
    {label: 'Income', amount: '12.00', category: 'INCOME', line: 'Added to your income'},
    {label: 'Refund', amount: '12.00', category: 'REFUND', line: 'Taken off your spending'},
  ] as const) {
    const openLeftOut = async (
      page: Page,
      bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
    ) => {
      const {bankAccounts} = await bankData({
        accounts: [
          {
            transactions: [
              {
                amount,
                bookingDate: '2026-08-12',
                description: `Example ${category}`,
                category,
                leftOutOfTotals: true,
              },
            ],
          },
        ],
      });
      const {details} = await openTransfer(page, bankAccounts[0].transactionIds[0]);
      await page.setViewportSize({width: 390, height: 844});
      await details.inTotals.click();
      await expect(details.totalsChoices).toHaveText([`${label}${line}`, BETWEEN, LEFT_OUT]);
      await animationsSettled(details.root);
      const names = [label, 'Own transfer', 'Left out'].map((name) =>
        details.totalsChoice(name).getByText(name, {exact: true}),
      );
      const places = async () =>
        Promise.all([details.root, ...(await allOf(details.totalsChoices)), ...names].map(boxOf));
      return {details, choice: details.totalsChoice(label), places};
    };

    test(`money that came in counts as ${label.toLowerCase()} when that is what it is, with nothing moving while it saves`, async ({
      page,
      bankData,
    }) => {
      const {details, choice, places} = await openLeftOut(page, bankData);
      const before = await places();
      const save = await holdRequests(page, '**/left-out-of-totals');
      try {
        await choice.click();
        await expect(choice).toContainText('Saving…');
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        save();
      }
      await expect(details.inTotals).toHaveText(`In totals${label}`);
      await details.inTotals.click();
      await expect(choice).toHaveAttribute('aria-pressed', 'true');
      await expectLinesUnbroken(page, details.totalsChoices);
    });

    test(`${label} that can't be saved says so with nothing moving, and pressing it again saves it`, async ({
      page,
      bankData,
    }) => {
      const {details, choice, places} = await openLeftOut(page, bankData);
      const before = await places();
      await errorReply(page, '**/left-out-of-totals', {
        body: {statusCode: 500, message: 'Internal server error'},
        times: 1,
      });
      await choice.click();
      await expect(choice).toContainText("Couldn't save · Try again");
      expect(layoutShifts(before, await places())).toEqual([]);
      await expect(details.root.getByRole('alert')).toHaveText(NOT_SAVED);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await choice.click();
      await expect(details.inTotals).toHaveText(`In totals${label}`);
    });
  }

  for (const {label, amount, category} of [
    {label: 'Spending', amount: '-12.00', category: 'SHOPPING'},
    {label: 'Income', amount: '12.00', category: 'INCOME'},
    {label: 'Refund', amount: '12.00', category: 'REFUND'},
  ] as const)
    test(`${label} that is not converted yet says it is not counted yet`, async ({
      page,
      bankData,
    }) => {
      const {bankAccounts} = await bankData({
        accounts: [
          {
            transactions: [
              {
                amount,
                category,
                currency: 'CHF',
                bookingDate: '2026-08-12',
                description: 'Example Shop',
              },
            ],
          },
        ],
      });
      const {details} = await openTransfer(page, bankAccounts[0].transactionIds[0]);
      await details.inTotals.click();
      await expect(details.totalsChoices).toHaveText([
        `${label}Not counted yet`,
        BETWEEN,
        LEFT_OUT,
      ]);
      await expect(details.totalsChoice(label)).toHaveAttribute('aria-pressed', 'true');
      await expectLinesUnbroken(page, details.totalsChoices);
    });
});
