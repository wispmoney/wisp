import {MERCHANT_SEARCH_MAX_LENGTH, type MerchantGroupsResponse} from '@wisp/contracts';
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
import {useHeldAnswer} from '@/hooks/use-held-answer';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';

export const TRANSACTIONS = 5;
const MERCHANTS = 3;
const NO_MERCHANTS: Pick<MerchantGroupsResponse, 'merchants' | 'total'> = {merchants: [], total: 0};

const WITHOUT_FILTERS = Object.fromEntries(
  BANK_TRANSACTION_FILTER_KEYS.map((key) => [key, undefined]),
);

export function useRecentTransactions(enabled: boolean) {
  const pages = useTransactionPages(
    bankQueryKeys.quickSearch(''),
    {},
    {
      pageSize: TRANSACTIONS,
      startsFrom: bankQueryKeys.transactions(WITHOUT_FILTERS, DEFAULT_BANK_TRANSACTION_SORT),
      enabled,
    },
  );
  const failure = useHeldFailure(pages);
  return {answer: pages.data?.pages[0], failure};
}

export function useFound(query: string) {
  const settled = useDebouncedValue(query);
  const isAsked = query !== '' && settled === query;
  const transactionPages = useTransactionPages(
    bankQueryKeys.quickSearch(settled),
    appendBankTransactionFilterParams(new URLSearchParams(), {search: settled}),
    {pageSize: TRANSACTIONS, enabled: isAsked, keepsOffDevice: true},
  );
  const canNameMerchant = settled.length <= MERCHANT_SEARCH_MAX_LENGTH;
  const merchantRead = useMatchingMerchants(settled, {
    limit: MERCHANTS,
    enabled: isAsked && canNameMerchant,
  });
  const transactionsFailure = useHeldFailure(transactionPages, {scope: settled});
  const merchantsFailure = useHeldFailure(merchantRead, {scope: settled});

  const transactionsNow = isAsked ? transactionPages.data?.pages[0] : undefined;
  const merchantsRead = canNameMerchant ? merchantRead.data : NO_MERCHANTS;
  const merchantsNow = isAsked && !merchantsFailure ? merchantsRead : undefined;
  const isMerchantAwaited = merchantsNow === undefined && !(isAsked && merchantsFailure);
  const isInTime = useIsInTime(transactionsNow && isMerchantAwaited ? settled : null);
  const isReady = !isMerchantAwaited || !isInTime;
  const failure = isAsked ? transactionsFailure : undefined;
  const [standing, setStanding] = useState({text: '', beforeMerchants: false});
  const nowStands = Boolean((transactionsNow && isReady) || failure);
  if (nowStands && standing.text !== settled)
    setStanding({text: settled, beforeMerchants: isMerchantAwaited});
  const shown = useHeldAnswer(isReady ? transactionsNow : undefined, 'transactions');
  return {
    areMerchantsLate: standing.beforeMerchants && Boolean(shown || failure),
    transactions: {
      now: transactionsNow,
      shown,
      failure,
    },
    merchants: {
      now: merchantsNow,
      shown: useHeldAnswer(merchantsNow, 'merchants'),
      failure: isAsked ? merchantsFailure : undefined,
      isAwaited: isMerchantAwaited,
    },
  };
}
