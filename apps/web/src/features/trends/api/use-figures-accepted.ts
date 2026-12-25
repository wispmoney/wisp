import {useStartData} from '@/features/add-data/use-start-data';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';

type Answer = {hasData: boolean; currency: string | null; hasAmounts?: boolean};

export function useFiguresAccepted() {
  const {mayBeEmpty} = useStartData();
  const accepted = useSettledCurrencyAccepted();
  return ({hasData, currency, hasAmounts = true}: Answer) =>
    (hasData || !mayBeEmpty) && (!hasAmounts || accepted(currency));
}
