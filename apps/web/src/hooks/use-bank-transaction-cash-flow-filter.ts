import type {BankTransactionCashFlowFilterValue} from '@wisp/contracts';

import {
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransactionFilterParams,
  type BankTransactionInternalMovementKind,
  isInternalMovementKind,
} from '@/features/banking/types/bank-transaction';

import {useBankTransactionArrayFilter} from './use-bank-transaction-array-filter';

/**
 * The cash flow filter's values and how one is switched: Currency exchange and Own transfer narrow Internal
 * movements, so both together are the parent and the parent alone is both.
 */
export function useBankTransactionCashFlowFilter(filters: BankTransactionFilterParams) {
  const {selectedValues, setSelectedValues} = useBankTransactionArrayFilter(filters, 'cashFlows');
  const internalKinds = selectedValues.includes('INTERNAL')
    ? [...BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS]
    : BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.filter((kind) => selectedValues.includes(kind));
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
    value: 'INTERNAL' | BankTransactionInternalMovementKind,
  ): BankTransactionInternalMovementKind[] => {
    if (value === 'INTERNAL') {
      if (internalKinds.length === 2) return [];
      return [...BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS];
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
