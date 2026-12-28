import {
  type BankTransactionsResponse,
  MERCHANT_SEARCH_MAX_LENGTH,
  type MerchantGroupsResponse,
} from '@wisp/contracts';
import {useState} from 'react';

import {appendBankTransactionFilterParams} from '@/features/banking/api/bank-transaction-filter-params';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import {
  BANK_TRANSACTION_FILTER_KEYS,
  DEFAULT_BANK_TRANSACTION_SORT,
} from '@/features/banking/types/bank-transaction';
import {useMatchingMerchants} from '@/features/merchants/api/use-matching-merchants';
import {useDebouncedValue} from '@/hooks/use-debounced-value';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsOverdue} from '@/hooks/use-is-overdue';

import type {FoundPage} from '../utils/find-pages';

export const TRANSACTIONS = 5;
const MERCHANTS = 3;
const HOLD_FOR_MS = 200;
const WAIT_FOR_MERCHANTS_MS = 500;

type FoundMerchants = Pick<MerchantGroupsResponse, 'merchants' | 'total'>;
const NO_MERCHANTS: FoundMerchants = {merchants: [], total: 0};

const WITHOUT_FILTERS = Object.fromEntries(
  BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, undefined]),
);
const ALL_TRANSACTIONS = bankQueryKeys.transactions(WITHOUT_FILTERS, DEFAULT_BANK_TRANSACTION_SORT);

export type Found = {
  text: string;
  isAnswered: boolean;
  pages: readonly FoundPage[];
  transactions?: BankTransactionsResponse;
  transactionsFailure?: Failure;
  merchants?: FoundMerchants;
  merchantsFailure?: Failure;
  areMerchantsLast: boolean;
  greyMerchants: number;
};

export const isNothing = ({text, isAnswered, pages, transactions, merchants}: Found) =>
  isAnswered &&
  text !== '' &&
  pages.length === 0 &&
  transactions?.total === 0 &&
  merchants?.total === 0;

const isSame = (one: Found, other: Found) =>
  one.text === other.text &&
  one.isAnswered === other.isAnswered &&
  one.transactions === other.transactions &&
  one.merchants === other.merchants &&
  one.transactionsFailure?.error === other.transactionsFailure?.error &&
  one.merchantsFailure?.error === other.merchantsFailure?.error;

function useReads(text: string, enabled: boolean) {
  const isSearching = text !== '';
  const transactionPages = useTransactionPages(
    bankQueryKeys.quickSearch(text),
    isSearching ? appendBankTransactionFilterParams(new URLSearchParams(), {search: text}) : {},
    {
      pageSize: TRANSACTIONS,
      enabled,
      keepsOffDevice: isSearching,
      startsFrom: isSearching ? undefined : ALL_TRANSACTIONS,
      startsWithOnePage: true,
    },
  );
  const canNameMerchant = isSearching && text.length <= MERCHANT_SEARCH_MAX_LENGTH;
  const merchantRead = useMatchingMerchants(text, {
    limit: MERCHANTS,
    enabled: enabled && canNameMerchant,
  });
  const merchantsFailure = useHeldFailure(merchantRead, {scope: text});
  return {
    transactions: transactionPages.data?.pages[0],
    transactionsFailure: useHeldFailure(transactionPages, {scope: text}),
    merchants: canNameMerchant ? merchantRead.data : NO_MERCHANTS,
    merchantsFailure: canNameMerchant ? merchantsFailure : undefined,
  };
}

export function useFound(query: string, pages: readonly FoundPage[], isOpen: boolean): Found {
  const settled = useDebouncedValue(query);
  const text = query === '' || !isOpen ? '' : settled;
  const isAsked = text === query;
  const {transactions, transactionsFailure, merchants, merchantsFailure} = useReads(
    text,
    isOpen && isAsked,
  );
  const [last, setLast] = useState<Found>();

  const areTransactionsKnown = Boolean(transactions ?? transactionsFailure);
  const hasNoTransaction = transactions?.total === 0;
  const areMerchantsKnown = Boolean(merchants ?? merchantsFailure);
  const areMerchantsLate = useIsOverdue(
    isAsked && areTransactionsKnown && !areMerchantsKnown ? text : null,
    WAIT_FOR_MERCHANTS_MS,
  );
  const isAnswered = isAsked && areTransactionsKnown && (areMerchantsKnown || areMerchantsLate);
  const isHoldOver = useIsOverdue(isAsked && !isAnswered ? text : null, HOLD_FOR_MS);

  const isHeld = !isAnswered && !isHoldOver;
  if (last && (!isOpen || isHeld)) return last;

  const stood = last?.text === query && last.isAnswered ? last : undefined;
  const rows = query === '' ? undefined : merchants?.merchants.length;
  const found: Found = {
    text: query,
    isAnswered,
    pages,
    transactions: isAnswered || (isAsked && hasNoTransaction) ? transactions : undefined,
    transactionsFailure: isAnswered ? transactionsFailure : undefined,
    merchants: isAsked ? merchants : undefined,
    merchantsFailure: isAsked ? merchantsFailure : undefined,
    areMerchantsLast: stood ? stood.areMerchantsLast : isAnswered && !areMerchantsKnown,
    greyMerchants: Math.max(1, rows ?? last?.greyMerchants ?? 1),
  };
  if (!last || !isSame(last, found)) setLast(found);
  return found;
}
