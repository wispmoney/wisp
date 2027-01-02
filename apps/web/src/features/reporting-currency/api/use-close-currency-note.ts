import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {CurrencyNoteCloseRequest, ReportingCurrency} from '@wisp/contracts';

import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {reportingCurrencyQueryKey} from './use-reporting-currency';

const closedHereQueryOptions = queryOptions<string | null>({
  queryKey: ['currency-note-closed-here'],
  queryFn: skipToken,
});

const withNoteClosedFor = (currency: string) => (settings?: ReportingCurrency) =>
  settings?.currency === currency ? {...settings, noteClosedFor: currency} : settings;

export function useCloseCurrencyNote() {
  const queryClient = useQueryClient();
  const {data: closedHere} = useQuery(closedHereQueryOptions);
  const writes = useWritesTo<void, string>([{queryKey: reportingCurrencyQueryKey}], {
    stores: (_answer, currency) => {
      queryClient.setQueryData(reportingCurrencyQueryKey, withNoteClosedFor(currency));
      queryClient.setQueryData(closedHereQueryOptions.queryKey, (here) =>
        here === currency ? null : here,
      );
    },
  });
  const {mutate} = useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: (currency: string) =>
      api.put<void>(
        '/reporting-currency/closed-note',
        {currency} satisfies CurrencyNoteCloseRequest,
        {failsInPlace: true},
      ),
  });
  const close = (currency: string) => {
    queryClient.setQueryData(closedHereQueryOptions.queryKey, currency);
    mutate(currency);
  };
  return {closedHere, close};
}
