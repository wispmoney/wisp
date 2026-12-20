import {
  BANK_TRANSACTION_INTERNAL_CASH_FLOWS,
  type BankTransactionCashFlowFilterValue,
  type BankTransactionInternalCashFlow,
} from '@wisp/contracts';

import {
  type BankTransactionFilterParams,
  isInternalMovementKind,
} from '@/features/banking/types/bank-transaction';

import {useBankTransactionArrayFilter} from './use-bank-transaction-array-filter';

export function useBankTransactionCashFlowFilter(filters: BankTransactionFilterParams) {
  const {selectedValues, setSelectedValues} = useBankTransactionArrayFilter(filters, 'cashFlows');
  const internalKinds = selectedValues.includes('INTERNAL')
    ? [...BANK_TRANSACTION_INTERNAL_CASH_FLOWS]
    : BANK_TRANSACTION_INTERNAL_CASH_FLOWS.filter((kind) => selectedValues.includes(kind));
  const getSelection = (value: BankTransactionCashFlowFilterValue): boolean | 'mixed' => {
    if (value === 'INTERNAL') {
      if (internalKinds.length === 2) return true;
      if (internalKinds.length === 1) return 'mixed';
      return false;
    }
    if (isInternalMovementKind(value)) return internalKinds.includes(value);
    return selectedValues.includes(value);
  };
  const nextInternalKinds = (
    value: 'INTERNAL' | BankTransactionInternalCashFlow,
  ): BankTransactionInternalCashFlow[] => {
    if (value === 'INTERNAL') {
      if (internalKinds.length === 2) return [];
      return [...BANK_TRANSACTION_INTERNAL_CASH_FLOWS];
    }
    if (internalKinds.includes(value)) return internalKinds.filter((kind) => kind !== value);
    return [...internalKinds, value];
  };
  const toggle = (value: BankTransactionCashFlowFilterValue) => {
    if (value === 'INTERNAL' || isInternalMovementKind(value)) {
      const otherFlows = selectedValues.filter(
        (selected) => selected !== 'INTERNAL' && !isInternalMovementKind(selected),
      );
      const kinds = nextInternalKinds(value);
      return setSelectedValues([
        ...otherFlows,
        ...(kinds.length === 2 ? ['INTERNAL' as const] : kinds),
      ]);
    }
    return setSelectedValues(
      selectedValues.includes(value)
        ? selectedValues.filter((selected) => selected !== value)
        : [...selectedValues, value],
    );
  };
  return {getSelection, toggle};
}
