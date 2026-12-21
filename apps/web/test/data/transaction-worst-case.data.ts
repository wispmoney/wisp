import {BANK_TRANSACTION_MAX_TAGS, TAG_COLORS} from '@wisp/contracts';
import type {
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

export const WORST_BANK = 'Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost';
export const WORST_ALIAS = 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026';
export const STUDIO = 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio';
export const PAYROLL = 'Northwind Industries Holdings Payroll';
export const PAYROLL_REFERENCE =
  '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789';
export const UNCONVERTED = 'Jo';
export const CAFE = 'Café 🍕 東京ラーメン';
export const WORST_TITLES = [STUDIO, PAYROLL_REFERENCE, UNCONVERTED, CAFE] as const;
export const SAVINGS_NAME = 'Savings';
export const CLOSED_NAME = 'Closed account';
export const WORST_NOTE =
  'Deposit for the renovation, to be settled against the final invoice in spring';

const done = (
  category: TestBankTransactionInput['category'],
): Partial<TestBankTransactionInput> => ({
  category,
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

const studioPayment = (bookingDate: string): TestBankTransactionInput => ({
  amount: '-12345678.90',
  bookingDate,
  counterpartyName: STUDIO,
  ...done('HOME_IMPROVEMENT'),
});

const WORST_TAGS = Array.from({length: BANK_TRANSACTION_MAX_TAGS}, (_, index) => ({
  name: `Verbouwing-en-onderhoud-woonkamer-26-${String(index).padStart(2, '0')}`,
  color: TAG_COLORS[index % TAG_COLORS.length],
}));

export const worstRows = {
  studio: {
    ...studioPayment('2026-11-10'),
    description:
      'SEPA OVERBOEKING IBAN: NL91ABNA0417164300 BIC: ABNANL2A NAAM: ALEKSANDRA WISNIEWSKA-KOWALCZYK INTERIOR DESIGN OMSCHRIJVING: FACTUUR 2026-000123456789/RENOVATIE',
    category: null,
    categoryStatus: 'PENDING',
    categoryWaitingUntil: '2027-10-28',
    note: WORST_NOTE,
    tags: WORST_TAGS,
  },
  payroll: {
    amount: '98765432.10',
    bookingDate: '2026-11-10',
    description: PAYROLL_REFERENCE,
    counterpartyName: PAYROLL,
    category: null,
    categoryStatus: 'PROCESSING',
  },
  unconverted: {
    amount: '-12345678.90',
    bookingDate: '2026-11-09',
    currency: 'CHF',
    description: UNCONVERTED,
    ...done('NEEDS_REVIEW'),
    categorySuggestions: ['TAXES_AND_GOVERNMENT', 'HOUSING_AND_UTILITIES', 'GIFTS_AND_DONATIONS'],
    leftOutOfTotals: true,
  },
  cafe: {
    amount: '-1234567.89',
    bookingDate: '2026-11-09',
    currency: 'SEK',
    instructedAmount: '108642.17',
    instructedCurrency: 'EUR',
    description: CAFE,
    category: 'HOUSING_AND_UTILITIES',
    categoryStatus: 'SKIPPED',
    categorySource: null,
    tags: WORST_TAGS.slice(0, 3),
  },
} satisfies Record<string, TestBankTransactionInput>;

export const studioHistory: TestBankTransactionInput[] = [
  ...['2026-10-13', '2026-09-15', '2026-08-18', '2026-07-21', '2026-06-23'].map(studioPayment),
  {amount: '80.00', bookingDate: '2026-03-20', counterpartyName: STUDIO, ...done('REFUND')},
  {
    amount: '-45.00',
    bookingDate: '2026-01-14',
    counterpartyName: STUDIO,
    ...done('HOME_IMPROVEMENT'),
  },
];

export const unconvertedHistory: TestBankTransactionInput[] = [
  {
    amount: '-5.00',
    bookingDate: '2026-10-28',
    currency: 'CHF',
    description: UNCONVERTED,
    ...done('SHOPPING'),
  },
  {amount: '-1.00', bookingDate: '2026-09-28', description: UNCONVERTED, ...done('SHOPPING')},
];

export const payrollHistory: TestBankTransactionInput[] = ['2026-10-10', '2026-09-10'].map(
  (bookingDate) => ({amount: '1.00', bookingDate, counterpartyName: PAYROLL, ...done('INCOME')}),
);

export const SAVINGS_IBAN = 'DE89370400440532013000';

export function worstCaseBank({
  current = [worstRows.studio, worstRows.unconverted],
  savings = [worstRows.payroll],
  closed = [worstRows.cafe],
}: Partial<
  Record<'current' | 'savings' | 'closed', TestBankTransactionInput[]>
> = {}): TestBankDataRequest {
  const accounts: TestBankAccountInput[] = [
    {alias: WORST_ALIAS, transactionsFetchedThrough: '2026-11-10', transactions: current},
    {
      name: SAVINGS_NAME,
      iban: SAVINGS_IBAN,
      transactionsFetchedThrough: '2026-11-10',
      transactions: savings,
    },
    {name: CLOSED_NAME, isActive: false, transactions: closed},
  ];
  return {bankName: WORST_BANK, accounts};
}

export const worstCaseWithHistory = () =>
  worstCaseBank({
    current: [worstRows.studio, worstRows.unconverted, ...studioHistory, ...unconvertedHistory],
    savings: [worstRows.payroll, ...payrollHistory],
  });

export const WORST_DAYS = `/transactions?date=${encodeURIComponent(JSON.stringify({from: '2026-11-09'}))}`;
export const BANK_NAME_LINE = `· ${WORST_BANK}`;
