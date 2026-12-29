import type {BankConnection} from '@wisp/contracts';

import {useGetBankBalanceTrend} from '@/features/banking/api/use-get-bank-balance-trend';
import {accountBalance} from '@/features/banking/utils/account-groups';
import {hasBalanceOf} from '@/features/banking/utils/known-accounts';
import {useLocalDate} from '@/hooks/use-local-date';
import {useMonthStartDay} from '@/hooks/use-month-start-day';

import {trendWindow} from '../utils/balance-range';
import {shownAccounts} from '../utils/missing-total';

export function useHasBalance(connections: BankConnection[], {isAsked}: {isAsked: boolean}) {
  const today = useLocalDate();
  const {interval, from} = trendWindow('all', today, useMonthStartDay());
  const shown = shownAccounts(connections);
  const hasOneNow = shown.some(({account}) => accountBalance(account) !== null);
  const mayHaveHadOne = isAsked && shown.length > 0 && !hasOneNow;
  const {data, isLoading} = useGetBankBalanceTrend(interval, from, today, today, {
    enabled: mayHaveHadOne,
  });
  if (hasOneNow) return true;
  if (!mayHaveHadOne) return false;
  if (isLoading) return undefined;
  return (
    !data ||
    hasBalanceOf(
      data.periods,
      shown.map(({account}) => account.id),
    )
  );
}
