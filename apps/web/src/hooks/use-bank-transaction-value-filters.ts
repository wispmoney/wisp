import {useNavigate} from '@tanstack/react-router';
import type {BankTransactionCashFlowFilterValue} from '@wisp/contracts';

import {
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransactionFilterParams,
} from '@/features/banking/types/bank-transaction';

import {useBankTransactionArrayFilter} from './use-bank-transaction-array-filter';

type InternalKind = (typeof BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS)[number];

export const isInternalKind = (value: BankTransactionCashFlowFilterValue): value is InternalKind =>
  (BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS as readonly string[]).includes(value);

/**
 * The cash flow filter's values and how one is switched: Currency exchange and Own transfer narrow Internal
 * movements, so both together are the parent and the parent alone is both.
 */
export function useCashFlowFilter(filters: BankTransactionFilterParams) {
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
    if (isInternalKind(value)) return internalKinds.includes(value);
    return selectedValues.includes(value);
  };
  const nextInternalKinds = (value: 'INTERNAL' | InternalKind): InternalKind[] => {
    if (value === 'INTERNAL') {
      if (internalKinds.length === 2) return [];
      return [...BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS];
    }
    if (internalKinds.includes(value)) return internalKinds.filter((kind) => kind !== value);
    return [...internalKinds, value];
  };
  const toggle = (value: BankTransactionCashFlowFilterValue) => {
    if (value === 'INTERNAL' || isInternalKind(value)) {
      const otherFlows = selectedValues.filter(
        (selected) => selected !== 'INTERNAL' && !isInternalKind(selected),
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

export const STATUS_FILTER_OPTIONS = [
  {key: 'needsAttention', label: 'To check'},
  {key: 'waiting', label: 'Waiting'},
] as const;

type StatusKey = (typeof STATUS_FILTER_OPTIONS)[number]['key'];

/** A row is to check or waiting, never both, so choosing one status drops the other. */
export function useStatusFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (key: StatusKey) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        needsAttention: undefined,
        waiting: undefined,
        [key]: filters[key] ? undefined : true,
      }),
    });
  return {isOn: (key: StatusKey) => Boolean(filters[key]), toggle};
}

/** One merchant at a time: choosing another replaces it, choosing it again drops it. */
export function useMerchantFilter(filters: BankTransactionFilterParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const toggle = (id: string) =>
    void navigate({
      search: (prev) => ({...prev, merchantGroup: filters.merchantGroup === id ? undefined : id}),
    });
  return {isOn: (id: string) => filters.merchantGroup === id, toggle};
}
