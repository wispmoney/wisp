import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';

import type {TrendsState} from '../hooks/use-trends-state';

export function TrendsMessage({state}: {state: TrendsState}) {
  switch (state.is) {
    case 'empty':
      return <AddFirstData page='trends' />;
    case 'asking':
      return <ReportingCurrencySetup />;
    case 'recalculating':
      return <RecalculatingTotals currency={state.currency} />;
    case 'fetching':
      return <FirstFetchMessage connections={state.connections} />;
  }
}
