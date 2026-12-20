import type {TestBankDataRequest, TestBankTransactionInput} from '@wisp/contracts';

export const MERCHANTS_NOW = new Date('2026-10-18T12:00:00+02:00');

export const BURGER = 'Example Burger';
export const BURGER_NL = 'Example Burger NL';
export const BURGER_ONLINE = 'Example Burger Online Ordering Platform Example City Central';

export const burgerPayment = (
  bookingDate: string | null,
  amount: string,
  counterpartyName = BURGER_NL,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  counterpartyName,
  description: counterpartyName,
  transactionType: 'CARD_PAYMENT',
  category: amount.startsWith('-') ? 'EATING_OUT' : 'REFUND',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  merchant: {brand: BURGER},
  ...overrides,
});

export const pendingBurgerPayment = (transactionDate: string, amount: string) =>
  burgerPayment(null, amount, BURGER_NL, {pending: true, transactionDate});

export const burgerYear = (): TestBankTransactionInput[] => [
  pendingBurgerPayment('2026-10-14', '-8.00'),
  burgerPayment('2026-10-12', '10.00'),
  burgerPayment('2026-10-12', '-20.00'),
  burgerPayment('2026-10-05', '-12.40', BURGER_ONLINE),
  burgerPayment('2026-09-16', '-5.00', BURGER_NL, {currency: 'CHF'}),
  burgerPayment('2026-09-15', '-5.00', BURGER_NL, {currency: 'CHF'}),
  ...['31', '24', '17', '10', '03'].map((day) =>
    burgerPayment(`2026-08-${day}`, '-8.00', BURGER_ONLINE),
  ),
  burgerPayment('2025-10-20', '-20.00', BURGER_ONLINE),
];

export const fetchedToday = (transactions: TestBankTransactionInput[]): TestBankDataRequest => ({
  syncedAt: '2026-10-18T09:00:00.000Z',
  accounts: [{transactionsFetchedThrough: '2026-10-18', transactions}],
});

export const UNBROKEN = 'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV';
export const UNBROKEN_STATEMENT_NAME =
  'EXAMPLEBURGERSTATEMENTNAMEWITHOUTANYSPACES/REF/2026-000123456789/EXAMPLECITY';

const unbrokenPayment = (
  bookingDate: string | null,
  amount: string,
  counterpartyName: string,
  overrides: Partial<TestBankTransactionInput> = {},
) =>
  burgerPayment(bookingDate, amount, counterpartyName, {merchant: {brand: UNBROKEN}, ...overrides});

export const unbrokenYear = (francs = '-5.00'): TestBankTransactionInput[] => [
  unbrokenPayment('2026-10-15', '85185.93', UNBROKEN_STATEMENT_NAME, {category: 'INCOME'}),
  unbrokenPayment(null, '-8.00', BURGER_NL, {pending: true, transactionDate: '2026-10-14'}),
  unbrokenPayment('2026-10-13', francs, BURGER_NL, {currency: 'CHF'}),
  unbrokenPayment('2026-10-06', '10.00', BURGER_NL),
  ...Array.from({length: 22}, (_, index) =>
    unbrokenPayment(
      `2026-09-${String(28 - index).padStart(2, '0')}`,
      '-123456.78',
      UNBROKEN_STATEMENT_NAME,
    ),
  ),
  unbrokenPayment('2026-08-26', '98765.43', UNBROKEN_STATEMENT_NAME, {category: 'INCOME'}),
  unbrokenPayment('2025-10-20', '-20.00', BURGER_ONLINE),
];
