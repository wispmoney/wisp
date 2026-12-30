import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {ReportingCurrency, ReportingCurrencyUpdateRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY, useCurrentAccountId} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {storeAnswer} from '@/utils/last-refresh';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {closeCurrencyNote} from '../utils/currency-note';
import {
  noteReportingCurrency,
  reportingCurrencyQueryKey,
  resetMoneyFigures,
} from './use-reporting-currency';

export const CURRENCY_SAVE_FAILED = "Couldn't save the currency. Try again.";

const CHOOSE_KEY = ['reporting-currency', 'choose'];

export function useChooseReportingCurrency({failsInPlace}: {failsInPlace?: boolean} = {}) {
  const queryClient = useQueryClient();
  const accountId = useCurrentAccountId();
  const isPending = useIsMutating({mutationKey: CHOOSE_KEY}) > 0;
  const written = [{queryKey: reportingCurrencyQueryKey}, {queryKey: CURRENT_ACCOUNT_KEY}];
  const writes = useWritesTo<ReportingCurrency, string>(written, {
    stores: async (saved) => {
      if (accountId && saved.currency) closeCurrencyNote(accountId, saved.currency);
      const previous = queryClient.getQueryData<ReportingCurrency>(reportingCurrencyQueryKey);
      storeAnswer(queryClient, reportingCurrencyQueryKey, saved);
      // apps/web/docs/frontend-conventions.md, "Query caches": the chooser checks both the noted and the cached
      // currency.
      const changed = noteReportingCurrency(queryClient, saved);
      if (!changed && previous?.currency === saved.currency) return;
      await Promise.all([
        resetMoneyFigures(queryClient),
        queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
      ]);
    },
  });
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: CHOOSE_KEY,
    meta: {savesChange: true},
    mutationFn: (currency: string) =>
      api.put<ReportingCurrency>(
        '/reporting-currency',
        {currency} satisfies ReportingCurrencyUpdateRequest,
        {failsInPlace},
      ),
  });

  return {choose: mutateAsync, isPending};
}
