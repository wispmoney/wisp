import {useReportAccounts} from '@/features/banking/api/use-report-accounts';
import {lacksRateFor} from '@/features/banking/utils/missing-rates';

import type {ReportFigures} from '../components/report-frame';

const WIDEST_CODE = 'MWK';

export function useMissingRateRooms({
  pace,
  fallbackCurrency,
}: Pick<ReportFigures, 'pace' | 'fallbackCurrency'>) {
  const {accounts = []} = useReportAccounts();
  const own = pace?.baseCurrency ?? fallbackCurrency;
  const others = accounts.map(({currency}) => currency).filter((currency) => currency !== own);
  return [lacksRateFor([WIDEST_CODE]), lacksRateFor(others)];
}
