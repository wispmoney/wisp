import type {ScopedSpendingPace} from '@wisp/contracts';
import type {MouseEvent} from 'react';

import {ReportTable} from '@/components/charts/report-table';
import {Layer} from '@/components/core/layer';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import {type SpendingDay, type TransactionsSearch, spendingLinks} from '../utils/spending-days';

type DailyFiguresProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  pace: ScopedSpendingPace;
  days: SpendingDay[];
  currency: string;
  onOpen: (date: string, to: TransactionsSearch, event: MouseEvent) => void;
};

export function DailyFigures({
  open,
  opener,
  onClose,
  pace,
  days,
  currency,
  onOpen,
}: DailyFiguresProps) {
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
    <Layer open={open} title='Daily figures' onClose={onClose} opener={opener}>
      <ReportTable
        data-testid='daily-figures'
        caption='Spending by day, with links to its transactions'
        names={{label: 'Day', room: 'day'}}
        columns={['Through the day', ...(compared ? ['Usual'] : []), 'On the day']}
        longest={longest}
        rows={days.map(({date, through, only, usual}) => {
          const links = spendingLinks(pace, date);
          const isUnknown = through === null || only === null;
          const usualCell = usual === null ? null : {text: money(usual)};
          return {
            key: date,
            name: dayLabel(date),
            spokenName: longDayLabel(date),
            cells: isUnknown
              ? 'no-data'
              : [
                  linked(date, through, links.through),
                  ...(compared ? [usualCell] : []),
                  linked(date, only, links.only),
                ],
          };
        })}
      />
    </Layer>
  );
}
