import {useNavigate} from '@tanstack/react-router';
import {useCallback} from 'react';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {TooltipProvider} from '@/components/ui/tooltip';
import {
  moneyFiguresReady,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';

import type {RecurringSearch} from '../types/recurring-search';
import {RecurringHeader, RecurringPage} from './recurring-page';

export function UpcomingPage({search}: {search: RecurringSearch}) {
  const navigate = useNavigate({from: '/upcoming/'});
  const asOf = useLocalDate();
  const ready = moneyFiguresReady(useReportingCurrency());
  const change = useCallback(
    (next: Partial<RecurringSearch>) =>
      void navigate({replace: true, resetScroll: false, search: (prev) => ({...prev, ...next})}),
    [navigate],
  );

  return (
    <TooltipProvider delayDuration={300}>
      <AppBodyLayout>
        {ready ? (
          <RecurringPage asOf={asOf} search={search} onChange={change} />
        ) : (
          <RecurringHeader />
        )}
      </AppBodyLayout>
    </TooltipProvider>
  );
}
