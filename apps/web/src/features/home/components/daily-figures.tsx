import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import type {MouseEvent} from 'react';

import {Figure} from '@/components/core/figure';
import {Layer} from '@/components/core/layer';
import {cn} from '@/utils/cn';
import {longestOf, measured} from '@/utils/figure-text';

import {type SpendingDay, type TransactionsSearch, spendingLinks} from '../utils/spending-days';
import {centsMoney, dayLabel, longDayLabel} from '../utils/spending-words';

type DailyFiguresProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  pace: ScopedSpendingPace;
  days: SpendingDay[];
  currency: string;
  onOpen: (date: string, to: TransactionsSearch, event: MouseEvent) => void;
};

const ROW =
  'figure relative grid grid-cols-[repeat(auto-fit,minmax(min(100%,var(--figure-need)),1fr))] items-baseline gap-x-1.5 border-b border-rule py-(--day-space) pl-14.5 [--day-space:--spacing(2)]';
const DAY_ROW = cn(
  ROW,
  'pointer-coarse:gap-y-press-gap pointer-coarse:[--day-space:calc(var(--spacing-press-gap)/2)]',
);
const DAY = 'absolute top-(--day-space) left-0 text-left font-normal';
const HEAD = 'text-right font-normal';
const FIRST_HEAD = cn(HEAD, 'w-max max-w-[calc(100%+(--spacing(7)))] justify-self-end');
const CELL = '@container text-right font-normal';
const LINK =
  'hit-area [--hit-side:--spacing(0.75)] rounded-focus text-action focus-inside hover:underline';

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
  const follow = (date: string, to: TransactionsSearch) => (event: MouseEvent) =>
    onOpen(date, to, event);
  const longest = longestOf(
    days.flatMap(({through, usual, only}) =>
      [through, usual, only].map((cents) => ({text: centsMoney(cents ?? 0, currency)})),
    ),
  );
  const row = {role: 'row', style: measured(longest)};
  const money = (cents: number) => (
    <Figure size='detail' longest={longest}>
      {centsMoney(cents, currency)}
    </Figure>
  );
  return (
    <Layer open={open} title='Daily figures' onClose={onClose} opener={opener}>
      <table
        role='table'
        className='flex w-full flex-col font-text text-detail text-ink'
        data-testid='daily-figures'
      >
        <caption className='sr-only'>Spending by day, with links to its transactions</caption>
        <thead role='rowgroup' className='text-ink-quiet'>
          <tr {...row} className={ROW}>
            <th role='columnheader' scope='col' className={DAY}>
              Day
            </th>
            <th role='columnheader' scope='col' className={FIRST_HEAD}>
              Through the day
            </th>
            {compared && (
              <th role='columnheader' scope='col' className={HEAD}>
                Usual
              </th>
            )}
            <th role='columnheader' scope='col' className={HEAD}>
              On the day
            </th>
          </tr>
        </thead>
        <tbody role='rowgroup'>
          {days.map((day) => {
            const links = spendingLinks(pace, day.date);
            return (
              <tr key={day.date} {...row} className={DAY_ROW}>
                <th role='rowheader' scope='row' className={DAY}>
                  <span aria-hidden>{dayLabel(day.date)}</span>
                  <span className='sr-only'>{longDayLabel(day.date)}</span>
                </th>
                {day.through === null || day.only === null ? (
                  <td
                    role='cell'
                    colSpan={compared ? 3 : 2}
                    className='col-span-full text-right text-ink-quiet'
                  >
                    No data
                  </td>
                ) : (
                  <>
                    <td role='cell' className={CELL}>
                      <Link
                        to='/transactions'
                        search={links.through}
                        onClick={follow(day.date, links.through)}
                        className={LINK}
                      >
                        {money(day.through)}
                      </Link>
                    </td>
                    {compared && (
                      <td role='cell' className={CELL}>
                        {day.usual !== null && money(day.usual)}
                      </td>
                    )}
                    <td role='cell' className={CELL}>
                      <Link
                        to='/transactions'
                        search={links.only}
                        onClick={follow(day.date, links.only)}
                        className={LINK}
                      >
                        {money(day.only)}
                      </Link>
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Layer>
  );
}
