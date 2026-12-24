import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';

import {TextAction} from '@/components/shared/text-action';
import {periodDrill} from '@/features/dashboard/utils/drill-links';

import {type SpendingPeriod, formatDay} from '../utils/spending-period';

export function PeriodTransactionsLink({
  period: {interval, at, start, end},
}: {
  period: SpendingPeriod;
}) {
  return (
    <TextAction asChild size='wrapping' className='-ml-2 justify-self-start'>
      <Link to='/transactions' search={periodDrill(start, end)}>
        Every transaction in {interval === 'month' ? formatDay(start, 'MMMM') : at}
        <ChevronRight aria-hidden='true' />
      </Link>
    </TextAction>
  );
}
