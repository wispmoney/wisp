import {
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransactionCashFlowFilterValue,
  queryDecoded,
} from '@wisp/contracts';
import type {z} from 'zod';

import {
  type BankTransactionSearchParams,
  bankTransactionLinkFilterSchema,
  bankTransactionPageSearchSchema,
  isInternalMovementKind,
} from '../types/bank-transaction';
import {isFilterSet} from './drill-filters';

type LinkFilter = z.output<typeof bankTransactionLinkFilterSchema>;

const linkFilter = queryDecoded(bankTransactionLinkFilterSchema);

const numberAsText = (value: unknown) => (typeof value === 'number' ? String(value) : value);

function validPart<K extends keyof LinkFilter>(key: K, value: unknown): LinkFilter[K] {
  const read = (part: unknown) => linkFilter.safeParse({[key]: part}).data?.[key];
  const whole = read(value);
  if (whole !== undefined) return whole;
  if (Array.isArray(value)) return read(value.filter((item) => read([item]) !== undefined));
  if (value && typeof value === 'object')
    return read(
      Object.fromEntries(
        Object.entries(value).filter(
          ([end, bound]: [string, unknown]) => read({[end]: bound}) !== undefined,
        ),
      ),
    );
  return undefined;
}

function withInternalMovementsAsOne(values: BankTransactionCashFlowFilterValue[]) {
  const allInternal =
    values.includes('INTERNAL') ||
    BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS.every((kind) => values.includes(kind));
  return BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES.filter((value) => {
    if (value === 'INTERNAL') return allInternal;
    if (isInternalMovementKind(value)) return !allInternal && values.includes(value);
    return values.includes(value);
  });
}

export function readBankTransactionSearch(
  address: Record<string, unknown>,
): BankTransactionSearchParams {
  const parts = bankTransactionLinkFilterSchema.keyof().options.map((key) => {
    const part = validPart(key, numberAsText(address[key]));
    return [key, isFilterSet(part) ? part : undefined];
  });
  const {cashFlows, baseAmount, ...filters} = bankTransactionLinkFilterSchema.parse(
    Object.fromEntries(parts),
  );
  return {
    ...filters,
    baseAmount: baseAmount === 'MISSING' ? baseAmount : undefined,
    cashFlows: cashFlows && withInternalMovementsAsOne(cashFlows),
    ...bankTransactionPageSearchSchema.parse(address),
  };
}
