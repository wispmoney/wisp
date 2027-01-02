import {useMutation, useMutationState, useQueryClient} from '@tanstack/react-query';
import type {CurrencyNoteCloseRequest, ReportingCurrency} from '@wisp/contracts';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {storeAnswer} from '@/utils/last-refresh';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {reportingCurrencyQueryKey} from './use-reporting-currency';

const closeKey = (accountId: string | undefined) => ['reporting-currency', 'close-note', accountId];

export function useCloseCurrencyNote() {
  const queryClient = useQueryClient();
  const mutationKey = closeKey(useCurrentAccountId());
  const closedHere = useMutationState({
    filters: {mutationKey},
    select: ({state}) => state.variables as string,
  });
  const writes = useWritesTo<ReportingCurrency, string>([{queryKey: reportingCurrencyQueryKey}], {
    stores: (saved) => storeAnswer(queryClient, reportingCurrencyQueryKey, saved),
  });
  const {mutate} = useMutation({
    ...writes,
    mutationKey,
    gcTime: Infinity,
    meta: {savesChange: true},
    mutationFn: (currency: string) =>
      api.put<ReportingCurrency>(
        '/reporting-currency/closed-note',
        {currency} satisfies CurrencyNoteCloseRequest,
        {failsInPlace: true},
      ),
  });
  return {closedHere, close: mutate};
}
