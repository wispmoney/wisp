import {type MouseEvent, useDeferredValue} from 'react';

import {ReportTable} from '@/components/charts/report-table';
import {Layer} from '@/components/core/layer';
import {longDayLabel} from '@/utils/day-labels';
import {longestOf} from '@/utils/figure-text';
import {centsMoney} from '@/utils/money';

import type {ReadingDay} from '../utils/reading-days';
import type {TransactionsSearch} from '../utils/spending-days';

const FIRST_ROWS = 62;

export type DayLinks = {through?: TransactionsSearch; only: TransactionsSearch};

export type DayNames = {
  title: string;
  caption: string;
  columns: {only?: string; through: string; change?: string; compared?: string};
  noData?: string;
};

type TableProps = Omit<DayNames, 'title'> & {
  days: ReadingDay[];
  currency: string;
  nameOf: (day: ReadingDay) => string;
  isDated: boolean;
  linksOf: (day: ReadingDay) => DayLinks;
  onOpen: (date: string, to: TransactionsSearch, event: MouseEvent) => void;
};

type DayByDayProps = TableProps & {
  title: string;
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
};

export function DayByDay({title, open, opener, onClose, ...table}: DayByDayProps) {
  return (
    <Layer open={open} title={title} onClose={onClose} opener={opener}>
      <DayTable {...table} />
    </Layer>
  );
}

function changesOf(days: ReadingDay[]) {
  const known = days.flatMap(({date, through}) => (through === null ? [] : [{date, through}]));
  return new Map(known.slice(1).map(({date, through}, i) => [date, through - known[i].through]));
}

function DayTable({
  caption,
  columns,
  noData,
  days,
  currency,
  nameOf,
  isDated,
  linksOf,
  onOpen,
}: TableProps) {
  const drawn = useDeferredValue(days.length, FIRST_ROWS);
  const isCompared = columns.compared !== undefined && days.some(({compared}) => compared !== null);
  const money = (cents: number) => centsMoney(cents, currency);
  const changes = changesOf(days);
  const changeCell = (cents: number | undefined) =>
    cents === undefined ? null : {text: `${cents > 0 ? '+' : ''}${money(cents)}`};
  const longest = longestOf(
    days.flatMap(({date, through, compared, only}) => [
      ...[through, compared, only].map((cents) => ({text: money(cents ?? 0)})),
      ...(columns.change ? [{text: changeCell(changes.get(date))?.text ?? ''}] : []),
    ]),
  );
  const cellOf = (date: string, cents: number | null, search?: TransactionsSearch) =>
    cents === null
      ? null
      : {
          text: money(cents),
          link: search && {
            to: '/transactions' as const,
            search,
            onClick: (event: MouseEvent) => onOpen(date, search, event),
          },
        };
  return (
    <ReportTable
      data-testid='day-by-day'
      caption={caption}
      noData={noData}
      names={{label: 'Day', room: isDated ? 'period' : 'day'}}
      columns={[
        ...(columns.only ? [columns.only] : []),
        columns.through,
        ...(columns.change ? [columns.change] : []),
        ...(isCompared ? [columns.compared!] : []),
      ]}
      longest={longest}
      rows={[...days]
        .reverse()
        .slice(0, drawn)
        .map((day) => {
          const {date, through, only, compared} = day;
          const links = linksOf(day);
          return {
            key: date,
            name: nameOf(day),
            spokenName: isDated || day.isRunning ? undefined : longDayLabel(date),
            cells:
              through === null
                ? 'no-data'
                : [
                    ...(columns.only ? [cellOf(date, only, links.only)] : []),
                    cellOf(date, through, links.through),
                    ...(columns.change ? [changeCell(changes.get(date))] : []),
                    ...(isCompared ? [cellOf(date, compared)] : []),
                  ],
          };
        })}
    />
  );
}
