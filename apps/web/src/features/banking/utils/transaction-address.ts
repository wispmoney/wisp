import {
  BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
  BANK_TRANSACTION_INTERNAL_MOVEMENT_KINDS,
  type BankTransactionCashFlowFilterValue,
  queryDecoded,
} from '@wisp/contracts';
import {z} from 'zod';

import {localDate} from '@/utils/month';

import {
  type BankTransactionSearchParams,
  bankTransactionLinkFilterSchema,
  bankTransactionPageSearchSchema,
  isInternalMovementKind,
} from '../types/bank-transaction';
import {isFilterSet} from './drill-filters';

type LinkFilter = z.output<typeof bankTransactionLinkFilterSchema>;

const linkFilter = queryDecoded(bankTransactionLinkFilterSchema);
const moment = z.iso.datetime({offset: true});

const numberAsText = (value: unknown) => (typeof value === 'number' ? String(value) : value);

const momentAsLocalDay = (value: unknown) => {
  const read = moment.safeParse(value);
  return read.success ? localDate(new Date(read.data)) : value;
};

const asWrittenNow = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).map(([end, bound]: [string, unknown]) => [
          end,
          momentAsLocalDay(numberAsText(bound)),
        ]),
      )
    : numberAsText(value);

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
    const part = validPart(key, asWrittenNow(address[key]));
    return [key, isFilterSet(part) ? part : undefined];
  });
  const {needsAttention, uncategorized, cashFlows, baseAmount, ...filters} =
    bankTransactionLinkFilterSchema.parse(Object.fromEntries(parts));
  return {
    ...filters,
    baseAmount: baseAmount === 'MISSING' ? baseAmount : undefined,
    cashFlows: cashFlows && withInternalMovementsAsOne(cashFlows),
    uncategorized: uncategorized ?? needsAttention,
    ...bankTransactionPageSearchSchema.parse(address),
  };
}
