import type {BankTransactionCashFlowFilterValue} from '@wisp/contracts';

import {
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransactionInternalMovementKind,
  isInternalMovementKind,
} from '@/features/banking/types/bank-transaction';

type Flow = BankTransactionCashFlowFilterValue;

const internalKindsOf = (selected: readonly Flow[]) =>
  selected.includes('INTERNAL')
    ? [...BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS]
    : BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.filter((kind) => selected.includes(kind));

export function cashFlowChecked(selected: readonly Flow[], value: Flow): boolean | 'mixed' {
  const internalKinds = internalKindsOf(selected);
  if (value === 'INTERNAL') {
    if (internalKinds.length === BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.length) return true;
    return internalKinds.length > 0 ? 'mixed' : false;
  }
  if (isInternalMovementKind(value)) return internalKinds.includes(value);
  return selected.includes(value);
}

export function toggledCashFlows(selected: readonly Flow[], value: Flow): Flow[] {
  if (value !== 'INTERNAL' && !isInternalMovementKind(value))
    return selected.includes(value)
      ? selected.filter((flow) => flow !== value)
      : [...selected, value];
  const internalKinds = internalKindsOf(selected);
  const others = selected.filter((flow) => flow !== 'INTERNAL' && !isInternalMovementKind(flow));
  let kinds: BankTransactionInternalMovementKind[];
  if (value === 'INTERNAL')
    kinds =
      internalKinds.length === BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.length
        ? []
        : [...BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS];
  else
    kinds = internalKinds.includes(value)
      ? internalKinds.filter((kind) => kind !== value)
      : [...internalKinds, value];
  return [
    ...others,
    ...(kinds.length === BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.length
      ? (['INTERNAL'] as const)
      : kinds),
  ];
}
