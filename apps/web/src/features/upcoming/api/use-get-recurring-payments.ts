import {recurringQueryKeys} from '@/features/banking/api/recurring-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';

export const useGetRecurringPayments = (seriesKey: string, {enabled = true} = {}) =>
  useTransactionPages(
    recurringQueryKeys.payments(seriesKey),
    {'filter[recurringSeriesKey]': seriesKey},
    {enabled},
  );
