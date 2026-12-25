import type {ScopedSpendingPace} from '@wisp/contracts';
import {type MouseEvent, useDeferredValue} from 'react';

import {ReportTable} from '@/components/charts/report-table';
import {Layer} from '@/components/core/layer';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {type SpendingDay, type TransactionsSearch, spendingLinks} from '../utils/spending-days';

const FIRST_ROWS = 62;

type TableProps = {
  pace: ScopedSpendingPace;
  chosen: string[] | undefined;
  days: SpendingDay[];
  against: string;
  currency: string;
  onOpen: (date: string, to: TransactionsSearch, event: MouseEvent) => void;
};

type DayByDayProps = TableProps & {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
};

export function DayByDay({open, opener, onClose, ...table}: DayByDayProps) {
  return (
    <Layer open={open} title='Day by day' onClose={onClose} opener={opener}>
      <DayTable {...table} />
    </Layer>
  );
}

function DayTable({pace, chosen, days, against, currency, onOpen}: TableProps) {
  const drawn = useDeferredValue(days.length, FIRST_ROWS);
  const isCompared = days.some(({compared}) => compared !== null);
  const money = (cents: number) => centsMoney(cents, currency);
  const longest = longestOf(
    days.flatMap(({through, compared, only}) =>
      [through, compared, only].map((cents) => ({text: money(cents ?? 0)})),
    ),
  );
  const linked = (date: string, cents: number, search: TransactionsSearch) => ({
    text: money(cents),
    link: {
      to: '/transactions' as const,
      search,
      onClick: (event: MouseEvent) => onOpen(date, search, event),
    },
  });
  return (
    <ReportTable
      data-testid='day-by-day'
      caption='Spending by day, with links to its transactions'
      names={{label: 'Day', room: 'day'}}
      columns={['Spent', 'Total so far', ...(isCompared ? [`${against} by then`] : [])]}
      longest={longest}
      rows={[...days]
        .reverse()
        .slice(0, drawn)
        .map(({date, through, only, compared}) => {
          const links = spendingLinks(pace, date, chosen);
          const isUnknown = through === null || only === null;
          const comparedCell = compared === null ? null : {text: money(compared)};
          return {
            key: date,
            name: dayLabel(date),
            spokenName: longDayLabel(date),
            cells: isUnknown
              ? 'no-data'
              : [
                  linked(date, only, links.only),
                  linked(date, through, links.through),
                  ...(isCompared ? [comparedCell] : []),
                ],
          };
        })}
    />
  );
}
