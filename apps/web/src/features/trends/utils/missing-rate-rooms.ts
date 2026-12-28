import type {BankConnection} from '@wisp/contracts';

import type {ReportFigures} from '../components/report-frame';
import {lacksRateFor} from './missing-rates';

const WIDEST_CODE = 'MWK';

export function missingRateRooms({
  pace,
  fallbackCurrency,
  currencies,
}: Pick<ReportFigures, 'pace' | 'fallbackCurrency' | 'currencies'>) {
  const own = pace?.baseCurrency ?? fallbackCurrency;
  const others = [...currencies.values()].filter((currency) => currency !== own);
  return [lacksRateFor([WIDEST_CODE]), lacksRateFor(others)];
}

export const currenciesOf = (connections: BankConnection[] = []): ReadonlyMap<string, string> =>
  new Map(
    connections
      .flatMap(({bankAccounts}) => bankAccounts)
      .filter(({isHidden}) => !isHidden)
      .map(({id, currency}) => [id, currency]),
  );
