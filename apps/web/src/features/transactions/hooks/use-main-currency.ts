import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';

export function useMainCurrency() {
  const {data} = useReportingCurrency();
  return data && !data.recalculating ? data.currency : null;
}
