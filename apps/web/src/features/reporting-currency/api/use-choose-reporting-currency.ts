import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {ReportingCurrency, ReportingCurrencyUpdateRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';

import {
  noteReportingCurrency,
  reportingCurrencyQueryKey,
  resetMoneyFigures,
} from './use-reporting-currency';

export const CURRENCY_SAVE_FAILED = "Couldn't save the currency. Try again.";

const CHOOSE_KEY = ['reporting-currency', 'choose'];

/**
 * Where it was chosen shows the result and reports a failure. Pending counts a choice from a form closed while it ran,
 * so one opened again waits for it.
 */
export function useChooseReportingCurrency() {
  const queryClient = useQueryClient();
  const isPending = useIsMutating({mutationKey: CHOOSE_KEY}) > 0;
  const {mutateAsync} = useMutation<ReportingCurrency, HttpError, string>({
    mutationKey: CHOOSE_KEY,
    mutationFn: (currency) =>
      api.put<ReportingCurrency>('/reporting-currency', {
        currency,
      } satisfies ReportingCurrencyUpdateRequest),
    onSuccess: async (saved) => {
      const previous = queryClient.getQueryData<ReportingCurrency>(reportingCurrencyQueryKey);
      queryClient.setQueryData(reportingCurrencyQueryKey, saved);
      // Noted here, so the readers don't drop the figures a second time. A read that cached the new currency
      // before this answer arrived leaves the cache unchanged but not yet noted, so both are checked.
      const changed = noteReportingCurrency(queryClient, saved);
      // Confirming the current currency changes no figure.
      if (!changed && previous?.currency === saved.currency) return;
      // Figures in the old currency must not stay on screen, and the account names the new one.
      await Promise.all([
        resetMoneyFigures(queryClient),
        queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
      ]);
    },
  });

  return {choose: mutateAsync, isPending};
}
