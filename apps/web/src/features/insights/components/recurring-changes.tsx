import {Link} from '@tanstack/react-router';
import type {RecurringChange} from '@wisp/contracts';
import {ArrowDownRight, ArrowUpRight, Repeat} from 'lucide-react';

import {NoteLine} from '@/components/shared/note-line';
import {SeriesTile} from '@/features/banking/components/recurring-series-tile';
import {
  formatAmount,
  newSeriesTitle,
  priceChangeTitle,
} from '@/features/banking/utils/recurring-format';
import {formatMoney} from '@/features/dashboard/utils/money';

import {useRecurringChanges} from '../api/use-recurring-changes';
import {formatDay} from '../utils/spending-period';
import {SPENDING_LINK} from '../utils/spending-row-classes';
import {PeriodList} from './period-list';

/** The bills whose price changed in the month, and the ones first paid in it. */
export function RecurringChanges({month, today}: {month: string; today: string}) {
  const {changes, isError, error, refetch} = useRecurringChanges(month, today);
  return (
    <PeriodList
      title='Recurring changes'
      remember='changes'
      failure={isError ? {error, retry: refetch} : undefined}
      rows={changes?.map((change) => (
        <li key={`${change.kind}-${change.series.key}`}>
          <Link to='/recurring' search={{series: change.series.key}} className={SPENDING_LINK}>
            <NoteLine tile={<SeriesTile series={change.series} />} {...noteOf(change)} />
          </Link>
        </li>
      ))}
    />
  );
}

/** At the month's own price, which a later change leaves as it was. */
function noteOf(change: RecurringChange) {
  const {series, amount} = change;
  if (change.kind === 'NEW_SERIES')
    return {
      title: newSeriesTitle(series.name),
      detail: `${formatAmount({...series, typicalAmount: amount})} · first on ${formatDay(change.firstDate)}`,
      icon: Repeat,
      tone: 'text-muted-foreground',
      endsInName: true,
    };
  const rose = Number(change.priceChange.amount) > 0;
  return {
    title: priceChangeTitle(series, change.priceChange),
    detail: `${formatMoney(amount, series.currency)} since ${formatDay(change.priceChange.since)}`,
    icon: rose ? ArrowUpRight : ArrowDownRight,
    tone: rose ? 'text-warning' : 'text-success',
  };
}
