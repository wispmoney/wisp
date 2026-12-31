import type {BankTransaction} from '@wisp/contracts';

import {useGetBankTransactionRecurring} from '@/features/banking/api/use-get-bank-transaction-recurring';
import {
  type NearbyScope,
  useGetNearbyTransactions,
} from '@/features/banking/api/use-get-nearby-transactions';
import {countWithLoaded} from '@/features/banking/utils/nearby-payments';
import {useGetMerchant} from '@/features/merchants/api/use-get-merchant';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';

export type PaymentsRead = ReturnType<typeof usePaymentsAround>;

export function usePaymentsAround(transaction: BankTransaction, {enabled}: {enabled: boolean}) {
  const {date, recurring, merchantGroupId} = transaction;
  const read = useGetBankTransactionRecurring(transaction, useLocalDate(), {enabled});
  const isUnread = useHeldFailure(read) !== undefined;
  const isScopeAwaited = recurring && read.isPending && !isUnread;
  const scopeOf = (): NearbyScope | null => {
    if (!enabled || date === null || isScopeAwaited) return null;
    if (read.data) return {recurringSeriesKey: read.data.key};
    return merchantGroupId ? {merchantGroup: merchantGroupId} : null;
  };
  const scope = scopeOf();
  const ofMerchant = scope !== null && 'merchantGroup' in scope;
  const {nearby, failure} = useGetNearbyTransactions(scope, transaction);
  const {merchant, isPending, fetchStatus} = useGetMerchant(
    ofMerchant ? scope.merchantGroup : undefined,
  );
  const total = nearby
    ? countWithLoaded(ofMerchant ? merchant?.count : nearby.total, nearby)
    : null;
  return {
    scope,
    isScopeAwaited: enabled && date !== null && isScopeAwaited,
    ofMerchant,
    nearby,
    failure,
    total,
    isCounting: ofMerchant && isPending && fetchStatus === 'fetching',
    merchantCount: ofMerchant ? total : null,
  };
}
