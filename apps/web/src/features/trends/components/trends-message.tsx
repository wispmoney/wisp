import type {ReactNode} from 'react';

import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {AllHiddenMessage} from '@/features/banking/components/all-hidden-message';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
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
    case 'firstFetch':
      return <FirstFetchMessage page='trends' connections={state.connections} now={state.now} />;
    case 'bankFailed':
      return (
        <FirstFetchFailedMessage page='trends' connections={state.connections} now={state.now} />
      );
    case 'allHidden':
      return <AllHiddenMessage page='trends' />;
    case 'unread':
    case 'failed':
    case 'offline':
    case 'data':
      return undefined;
  }
}
