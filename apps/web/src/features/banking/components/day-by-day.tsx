import type {ScopedSpendingPace} from '@wisp/contracts';
import type {MouseEvent} from 'react';

import {ReportTable} from '@/components/charts/report-table';
import {Layer} from '@/components/core/layer';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {type SpendingDay, type TransactionsSearch, spendingLinks} from '../utils/spending-days';

type DayByDayProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  pace: ScopedSpendingPace;
  chosen: string[] | undefined;
  days: SpendingDay[];
  currency: string;
  onOpen: (date: string, to: TransactionsSearch, event: MouseEvent) => void;
};

export function DayByDay({
  open,
  opener,
  onClose,
  pace,
  chosen,
  days,
  currency,
  onOpen,
}: DayByDayProps) {
  const compared = days.some(({usual}) => usual !== null);
  const money = (cents: number) => centsMoney(cents, currency);
  const longest = longestOf(
    days.flatMap(({through, usual, only}) =>
      [through, usual, only].map((cents) => ({text: money(cents ?? 0)})),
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
    <Layer open={open} title='Day by day' onClose={onClose} opener={opener}>
      <ReportTable
        data-testid='day-by-day'
        caption='Spending by day, with links to its transactions'
        names={{label: 'Day', room: 'day'}}
        columns={['Spent', 'Total so far', ...(compared ? ['Usual by then'] : [])]}
        longest={longest}
        rows={[...days].reverse().map(({date, through, only, usual}) => {
          const links = spendingLinks(pace, date, chosen);
          const isUnknown = through === null || only === null;
          const usualCell = usual === null ? null : {text: money(usual)};
          return {
            key: date,
            name: dayLabel(date),
            spokenName: longDayLabel(date),
            cells: isUnknown
              ? 'no-data'
              : [
                  linked(date, only, links.only),
                  linked(date, through, links.through),
                  ...(compared ? [usualCell] : []),
                ],
          };
        })}
      />
    </Layer>
  );
}
