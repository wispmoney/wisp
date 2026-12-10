import {createFileRoute, stripSearchParams, useNavigate} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {useCallback} from 'react';

import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {TooltipProvider} from '@/components/ui/tooltip';
import {RecurringHeader, RecurringPage} from '@/features/banking/components/recurring-page';
import {
  type RecurringSearch,
  recurringSearchSchema,
} from '@/features/banking/types/recurring-search';
import {
  moneyFiguresReady,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {useHasRail} from '@/hooks/use-has-rail';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/recurring/')({
  head: pageHead('Recurring'),
  component: Recurring,
  validateSearch: zodValidator(recurringSearchSchema),
  search: {middlewares: [stripSearchParams(['view'] as never)]},
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function Recurring() {
  const search = Route.useSearch();
  const navigate = useNavigate({from: '/recurring/'});
  const asOf = useLocalDate();
  const panelOpen = useHasRail() && Boolean(search.series);
  // The page waits while the owner still has to choose a currency or its amounts are converted.
  const ready = moneyFiguresReady(useReportingCurrency());
  // Replace rather than push, so Back leaves the page instead of stepping through series;
  // the list keeps its scroll position while a series opens beside it.
  const change = useCallback(
    (next: Partial<RecurringSearch>) =>
      void navigate({replace: true, resetScroll: false, search: (prev) => ({...prev, ...next})}),
    [navigate],
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className={cn(
          'transition-[padding] duration-200 motion-reduce:transition-none',
          panelOpen && 'pr-80 xl:pr-104',
        )}
      >
        <AppBodyLayout>
          {ready ? (
            <RecurringPage asOf={asOf} search={search} onChange={change} />
          ) : (
            <RecurringHeader />
          )}
        </AppBodyLayout>
      </div>
    </TooltipProvider>
  );
}
