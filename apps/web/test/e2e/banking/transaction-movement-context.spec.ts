import type {BankTransaction, BankTransactionCounterpart} from '@wisp/contracts';

import {formatBankTransactionExchangeRate} from '../../../src/features/banking/utils/formatters';
import {createAccount} from '../../data/account.data';
import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockBankConnections, mockBankRefresh, mockJson} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';

const OUT = '00000000-0000-4000-8000-000000000901';
const IN = '00000000-0000-4000-8000-000000000902';
const logo = (color: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${color}"/></svg>`,
  );
const logos = {Alpha: logo('#808080'), Beta: logo('#4080c0')};
const outgoing: BankTransaction = createBankTransaction({
  id: OUT,
  transactionDate: '2026-10-14',
  bookingDate: '2026-10-14',
  valueDate: null,
  description: 'Example account movement',
  displayDescription: 'Example account movement',
  counterpartyName: null,
  amount: '-80.00',
  currency: 'EUR',
  creditDebitIndicator: 'DBIT',
  direction: 'EXPENSE',
  transactionType: 'TRANSFER',
  transactionStatus: 'BOOK',
  category: null,
  categoryStatus: 'COMPLETED',
  categorySource: null,
  categoryConfidence: null,
  financialEventType: null,
  cashFlowTreatment: 'INTERNAL',
  ownTransfer: null,
  ownTransferOverride: null,
  currencyExchangeCounterpart: null,
  bankName: 'Example Alpha Bank',
  bankCountry: 'NL',
  bankAccountName: 'Example Owner',
  bankAccountAlias: 'Example international household spending account',
});

function counterpart(transaction: BankTransaction): BankTransactionCounterpart {
  const {id, bankName, bankAccountName, bankAccountAlias, amount, currency, bookingDate} =
    transaction;
  return {id, bankName, bankAccountName, bankAccountAlias, amount, currency, bookingDate};
}

// The rail and every sheet stack the two accounts, the money's route read from top to bottom.
for (const width of [1440, 768, 390, 320]) {
  for (const exchange of [false, true]) {
    test.describe(`${exchange ? 'exchange' : 'own transfer'} account context at ${width}px`, () => {
      test.use({storageState: {cookies: [], origins: []}, viewport: {width, height: 900}});
      test('aligns account facts and follows the linked leg', async ({page}) => {
        await mockJson(
          page,
          '**/accounts/me',
          createAccount({
            id: '00000000-0000-4000-8000-000000000900',
            name: 'Example Owner',
            email: 'movement@example.com',
          }),
        );
        await mockBankRefresh(page);
        await mockBankConnections(
          page,
          ['Alpha', 'Beta'].map((name, index) => ({
            id: `00000000-0000-4000-8000-00000000090${index + 3}`,
            provider: 'EXAMPLE',
            aspspName: `Example ${name} Bank`,
            aspspCountry: 'NL',
            status: 'AUTHORIZED',
            consentValidUntil: null,
            lastSyncedAt: null,
            lastSuccessfulSyncAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            lastSyncError: null,
            nextSyncAt: null,
            syncStatus: 'IDLE',
            baseCurrency: 'EUR',
            // Two EUR accounts at the second bank: one of them needs its own name to be told apart.
            bankAccounts:
              name === 'Beta'
                ? MOCK_CONNECTION.bankAccounts.map((account, accountIndex) => ({
                    ...account,
                    id: `00000000-0000-4000-8000-00000000091${accountIndex}`,
                  }))
                : [],
          })),
        );
        await mockJson(
          page,
          '**/bank-connections/aspsps',
          ['Alpha', 'Beta'].map((name) => ({
            name: `Example ${name} Bank`,
            country: 'NL',
            logoUrl: name === 'Alpha' ? logos.Alpha : logos.Beta,
          })),
        );
        const source = {...outgoing};
        const destination: BankTransaction = {
          ...source,
          id: IN,
          bankName: 'Example Beta Bank',
          bankAccountName: 'Example Owner Savings',
          bankAccountAlias: null,
          amount: exchange ? '91.99' : '80.00',
          currency: exchange ? 'USD' : 'EUR',
          direction: 'INCOME',
          creditDebitIndicator: 'CRDT',
        };
        if (exchange) {
          for (const leg of [source, destination])
            Object.assign(leg, {
              financialEventType: 'CURRENCY_EXCHANGE',
              exchangeRate: '1.149876543210000000',
              exchangeRateUnitCurrency: 'EUR',
              exchangeRateType: 'SPOT',
            });
          source.currencyExchangeCounterpart = counterpart(destination);
          destination.currencyExchangeCounterpart = counterpart(source);
        } else {
          source.ownTransfer = {evidence: 'IBAN', counterpart: counterpart(destination)};
          destination.ownTransfer = {evidence: 'IBAN', counterpart: counterpart(source)};
        }
        for (const leg of [source, destination])
          await mockJson(page, `**/bank-transactions/${leg.id}`, leg);
        await mockJson(page, `${API_URL}/bank-transactions?**`, {
          transactions: [source, destination],
          total: 2,
        });
        await page.goto(`/transactions?transactionId=${OUT}`);
        const inspector = page.getByTestId('bank-transaction-inspector');
        const movement = inspector.getByRole('region', {name: 'Internal movement'});
        await expect(movement).toBeVisible();
        if (exchange) await expect(movement).toContainText('1 EUR ≈ 1.1499 USD');
        await animationsSettled(inspector);
        const from = movement.getByTestId('movement-own');
        const to = movement.getByTestId('movement-counterpart');
        const [fromBox, toBox, section] = await Promise.all([
          boxOf(from),
          boxOf(to),
          boxOf(movement),
        ]);
        expect(toBox.y).toBeGreaterThan(fromBox.y + fromBox.height);
        // The other side's whole row is the link, so its hover runs to both edges of the group.
        expect(Math.abs(toBox.x - section.x)).toBeLessThan(1);
        expect(Math.abs(toBox.width - section.width)).toBeLessThan(1);
        await expect(from.getByTestId('bank-logo').locator('img')).toHaveJSProperty(
          'complete',
          true,
        );
        await expect(to.getByTestId('bank-logo').locator('img')).toHaveJSProperty(
          'naturalWidth',
          40,
        );
        await expect(from.getByTestId('bank-logo').locator('img')).toHaveAttribute(
          'src',
          logos.Alpha,
        );
        await expect(to.getByTestId('bank-logo').locator('img')).toHaveAttribute('src', logos.Beta);
        // Each side is its alias, else its bank; under it the direction, the bank behind an alias, the account's own
        // name where another account shares bank and currency, and the currency.
        await expect(from.getByTestId('movement-account')).toHaveText(
          'Example international household spending account',
        );
        await expect(from.getByTestId('movement-bank')).toHaveText(
          'From · Example Alpha Bank · EUR',
        );
        await expect(to.getByTestId('movement-account')).toHaveText('Example Beta Bank');
        await expect(to.getByTestId('movement-bank')).toHaveText(
          exchange ? 'To · USD' : 'To · Example Owner Savings · EUR',
        );
        // Both sides read in one frame, so a rail still sliding in moves them together.
        for (const row of ['account', 'bank']) {
          const [top, bottom] = await movement.evaluate(
            (root, testId) =>
              [...root.querySelectorAll(`[data-testid="${testId}"]`)]
                .slice(0, 2)
                .map((element) => element.getBoundingClientRect())
                .map(({x, height}) => ({x, height})),
            `movement-${row}`,
          );
          expect(Math.abs(top.x - bottom.x)).toBeLessThan(1);
          // One line each: a long alias is cut short, not wrapped.
          expect(top.height).toBeLessThan(24);
        }
        // Amounts show only when the two sides differ in currency; the summary above already says a transfer's.
        if (exchange) await expect(from.getByTestId('movement-amount')).toHaveText('-€80.00');
        else await expect(movement.getByTestId('movement-amount')).toHaveCount(0);
        await expect(to).toHaveAccessibleName(
          `Open the other side: Example Beta Bank, ${exchange ? '$91.99' : '€80.00'}`,
        );
        if (exchange) await expect(to).toContainText('$91.99');
        if (exchange) await expect(movement).toContainText('1 EUR ≈ 1.1499 USD');
        await expectNoHorizontalOverflow(page);
        await to.click();
        await expect(page).toHaveURL(new RegExp(`transactionId=${IN}`));
        await expect(inspector.getByTestId('bank-transaction-detail-amount')).toContainText(
          exchange ? '$91.99' : '€80.00',
        );
        if (exchange) {
          await expect(movement).toContainText('1 EUR ≈ 1.1499 USD');
          await inspector.getByRole('button', {name: 'Bank details', exact: true}).click();
          await expect(
            inspector.getByText('1 EUR ≈ 1.1499 USD (SPOT)', {exact: true}),
          ).toBeVisible();
        }
      });
    });
  }
}

test.describe('own transfer settings', () => {
  test.use({storageState: {cookies: [], origins: []}, viewport: {width: 1440, height: 900}});
  test('say who decided, and offer Let Wisp decide only when Wisp would decide or pair otherwise', async ({
    page,
  }) => {
    // One load of the details per decision.
    test.slow();
    await mockJson(
      page,
      '**/accounts/me',
      createAccount({
        id: '00000000-0000-4000-8000-000000000900',
        name: 'Example Owner',
        email: 'movement@example.com',
      }),
    );
    await mockBankRefresh(page);
    let transaction: BankTransaction = outgoing;
    // Null stands for Wisp's answer failing to load.
    let recognition: {automatic: boolean; counterpartId: string | null} | null = {
      automatic: false,
      counterpartId: null,
    };
    await page.route(`**/bank-transactions/${OUT}/own-transfer`, (route) =>
      recognition
        ? route.fulfill({json: recognition})
        : route.fulfill({status: 503, json: {statusCode: 503, message: 'Service Unavailable'}}),
    );
    await page.route(`**/bank-transactions/${OUT}`, (route) => route.fulfill({json: transaction}));
    await page.route(`${API_URL}/bank-transactions?**`, (route) =>
      route.fulfill({json: {transactions: [transaction], total: 1}}),
    );
    const marked = {evidence: 'MANUAL', counterpart: null} as const;
    const pairedWithIn = {
      evidence: 'MANUAL',
      counterpart: counterpart({...outgoing, id: IN, amount: '80.00'}),
    } as const;
    const ELSEWHERE = '00000000-0000-4000-8000-000000000903';
    for (const state of [
      {
        override: 'MARKED',
        ownTransfer: marked,
        recognition: {automatic: false, counterpartId: null},
        decision: "You marked this as an own transfer. Wisp wouldn't recognize it on its own.",
        handBack: true,
      },
      {
        override: 'MARKED',
        ownTransfer: marked,
        recognition: null,
        decision: 'You marked this as an own transfer.',
        handBack: true,
      },
      {
        override: 'MARKED',
        ownTransfer: pairedWithIn,
        recognition: {automatic: true, counterpartId: IN},
        decision: 'You marked this as an own transfer. Wisp recognizes it too.',
        handBack: false,
      },
      {
        override: 'MARKED',
        ownTransfer: pairedWithIn,
        recognition: {automatic: true, counterpartId: ELSEWHERE},
        decision: 'You marked this as an own transfer. Wisp would pair it with another payment.',
        handBack: true,
      },
      {
        override: 'UNMARKED',
        ownTransfer: null,
        recognition: {automatic: true, counterpartId: IN},
        decision: 'You marked this as not an own transfer. Wisp would count it as one.',
        handBack: true,
      },
      {
        override: 'UNMARKED',
        ownTransfer: null,
        recognition: {automatic: false, counterpartId: null},
        decision: "You marked this as not an own transfer. Wisp wouldn't count it as one either.",
        handBack: false,
      },
      {
        override: null,
        ownTransfer: null,
        recognition: {automatic: false, counterpartId: null},
        decision:
          "Wisp doesn't count this as an own transfer. Mark it to exclude it from income and spending.",
        handBack: false,
      },
    ] as const) {
      transaction = {
        ...outgoing,
        ownTransferOverride: state.override,
        ownTransfer: state.ownTransfer,
        cashFlowTreatment: state.ownTransfer ? 'INTERNAL' : 'EXPENSE',
      };
      recognition = state.recognition;
      await page.goto(`/transactions?transactionId=${OUT}`);
      const inspector = page.getByTestId('bank-transaction-inspector');
      await inspector.getByRole('button', {name: 'Transfer settings', exact: true}).click();
      await expect(inspector.getByTestId('transfer-decision')).toHaveText(state.decision);
      await expect(inspector.getByRole('button', {name: 'Let Wisp decide'})).toHaveCount(
        state.handBack ? 1 : 0,
      );
      // An own transfer is out of income and spending with Leave out off, and its line says so.
      await expect(inspector.getByTestId('left-out-setting')).toContainText(
        state.ownTransfer ? 'Outside income and spending already.' : 'Counted in every total.',
      );
    }
  });
});

for (const {name, rate, unit, currency, instructed, expected} of [
  {
    name: 'small rates',
    rate: '0.000035891234',
    unit: 'VND',
    currency: 'EUR',
    instructed: null,
    expected: '1 VND ≈ 0.000035891 EUR',
  },
  {
    name: 'whole rates',
    rate: '1.000000000000000000',
    unit: 'EUR',
    currency: 'USD',
    instructed: null,
    expected: '1 EUR ≈ 1 USD',
  },
  {
    name: 'instructed currency',
    rate: '1.46812345',
    unit: 'EUR',
    currency: 'EUR',
    instructed: 'CAD',
    expected: '1 EUR ≈ 1.4681 CAD',
  },
  {
    name: 'unknown unit',
    rate: '1.14987654321',
    unit: null,
    currency: 'USD',
    instructed: null,
    expected: null,
  },
  {
    name: 'unknown quote',
    rate: '1.200000',
    unit: 'EUR',
    currency: 'EUR',
    instructed: null,
    expected: null,
  },
  {name: 'missing rate', rate: null, unit: null, currency: 'EUR', instructed: null, expected: null},
]) {
  test(`formats exchange quotes with ${name}`, () => {
    expect(
      formatBankTransactionExchangeRate({
        ...outgoing,
        exchangeRate: rate,
        exchangeRateUnitCurrency: unit,
        currency,
        instructedCurrency: instructed,
      }),
    ).toBe(expected);
  });
}
