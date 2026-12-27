import type {ReactNode} from 'react';

import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import type {PageState} from '@/features/banking/utils/page-state';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';

export function trendsMessage(state: PageState): ReactNode {
  switch (state.is) {
    case 'nothing':
      return <AddFirstData page='trends' />;
    case 'asking':
      return <ReportingCurrencySetup />;
    case 'recalculating':
      return <RecalculatingTotals currency={state.currency} />;
    case 'arriving':
    case 'late':
      return <FirstFetchMessage connections={state.connections} />;
    case 'unread':
    case 'bankFailed':
    case 'failed':
    case 'offline':
    case 'data':
      return undefined;
  }
}
