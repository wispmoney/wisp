import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {ReportingCurrency, ReportingCurrencyUpdateRequest} from '@wisp/contracts';

import {mayHaveArrived} from '@/features/banking/api/transaction-writes';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';
import {storeAnswer} from '@/utils/last-refresh';

import {
  noteReportingCurrency,
  reportingCurrencyQueryKey,
  resetMoneyFigures,
} from './use-reporting-currency';

export const CURRENCY_SAVE_FAILED = "Couldn't save the currency. Try again.";

const CHOOSE_KEY = ['reporting-currency', 'choose'];

export function useChooseReportingCurrency({failsInPlace}: {failsInPlace?: boolean} = {}) {
  const queryClient = useQueryClient();
  const isPending = useIsMutating({mutationKey: CHOOSE_KEY}) > 0;
  const {mutateAsync} = useMutation<ReportingCurrency, HttpError, string>({
    mutationKey: CHOOSE_KEY,
    mutationFn: (currency) =>
      api.put<ReportingCurrency>(
        '/reporting-currency',
        {currency} satisfies ReportingCurrencyUpdateRequest,
        {failsInPlace},
      ),
    onError: (error) => {
      if (mayHaveArrived(error))
        void queryClient.invalidateQueries({queryKey: reportingCurrencyQueryKey});
    },
    onSuccess: async (saved) => {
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

  return {choose: mutateAsync, isPending};
}
