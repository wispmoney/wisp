import {Link} from '@tanstack/react-router';
import {ChevronRight} from 'lucide-react';

import {TextAction} from '@/components/shared/text-action';
import {periodDrill} from '@/features/dashboard/utils/drill-links';

import {type SpendingPeriod, formatDay} from '../utils/spending-period';

export function PeriodTransactionsLink({
  period: {interval, at, start, end, running},
  today,
}: {
  period: SpendingPeriod;
  today: string;
}) {
  return (
    <TextAction
      asChild
      className='-ml-2 h-auto min-h-7 justify-self-start text-left whitespace-normal'
    >
      <Link to='/transactions' search={periodDrill(start, running ? today : end)}>
        Every transaction in {interval === 'month' ? formatDay(start, 'MMMM') : at}
        <ChevronRight aria-hidden='true' />
      </Link>
    </TextAction>
  );
}
