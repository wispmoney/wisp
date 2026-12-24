import {recurringQueryKeys} from './recurring-query-keys';
import {useTransactionPages} from './use-transaction-pages';

export const useGetRecurringPayments = (seriesKey: string) =>
  useTransactionPages(recurringQueryKeys.payments(seriesKey), {
    'filter[recurringSeriesKey]': seriesKey,
  });
