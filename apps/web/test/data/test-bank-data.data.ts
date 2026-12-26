import type {TestBankTransactionInput} from '@wisp/contracts';

export const TODAY = new Date('2026-11-10T12:00:00+01:00');

export const shopRow = (
  index: number,
  bookingDate: string,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount: '-10.00',
  bookingDate,
  description: `Example Shop ${index + 1}`,
  category: 'GROCERIES',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  ...overrides,
});

export const paying = (description: string, amount: string) =>
  shopRow(0, '2026-11-01', {description, amount});

const historyDate = (index: number) => {
  if (index < 2) return '2026-11-10';
  if (index < 4) return '2026-11-09';
  if (index < 6) return '2026-11-08';
  if (index < 48) return '2026-10-01';
  if (index < 50) return '2025-12-31';
  return '2025-06-01';
};

const historyState = (index: number): Partial<TestBankTransactionInput> => {
  if (index === 1) return {category: 'NEEDS_REVIEW'};
  if (index === 4) return {category: null, categoryStatus: 'FAILED', categorySource: null};
  if (index === 5) return {amount: '25.00', category: 'NEEDS_REVIEW'};
  if (index % 3 === 0) return {category: 'SHOPPING'};
  return {};
};

export const history = () =>
  Array.from({length: 120}, (_, index) => shopRow(index, historyDate(index), historyState(index)));
