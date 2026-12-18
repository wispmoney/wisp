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
import {useLocalDate} from '@/hooks/use-local-date';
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
