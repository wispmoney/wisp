import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import type {CSSProperties, MouseEvent} from 'react';

import {Figure} from '@/components/core/figure';
import {Layer} from '@/components/core/layer';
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

const ROW = 'flex flex-wrap items-baseline gap-x-1.5 border-b border-rule py-2';
const DAY = 'w-13 shrink-0 text-left font-normal';
const CELL = 'figure figure-line text-right font-normal';
const THROUGH = 'Through the day';
const USUAL = 'Usual';
const ONLY = 'On the day';
const LINK = 'rounded-focus text-action hit-area hover:underline';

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
  const column = (heading: string) => ({
    className: CELL,
    style: {...measured(longest), '--figure-heading': heading.length} as CSSProperties,
  });
  const [through, usual, only] = [THROUGH, USUAL, ONLY].map(column);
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
          <tr role='row' className={ROW}>
            <th role='columnheader' scope='col' className={DAY}>
              Day
            </th>
            <th role='columnheader' scope='col' {...through}>
              {THROUGH}
            </th>
            {compared && (
              <th role='columnheader' scope='col' {...usual}>
                {USUAL}
              </th>
            )}
            <th role='columnheader' scope='col' {...only}>
              {ONLY}
            </th>
          </tr>
        </thead>
        <tbody role='rowgroup'>
          {days.map((day) => {
            const links = spendingLinks(pace, day.date);
            return (
              <tr key={day.date} role='row' className={ROW}>
                <th role='rowheader' scope='row' className={DAY}>
                  <span aria-hidden>{dayLabel(day.date)}</span>
                  <span className='sr-only'>{longDayLabel(day.date)}</span>
                </th>
                {day.through === null || day.only === null ? (
                  <td
                    role='cell'
                    colSpan={compared ? 3 : 2}
                    className='flex-1 text-right text-ink-quiet'
                  >
                    No data
                  </td>
                ) : (
                  <>
                    <td role='cell' {...through}>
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
                      <td role='cell' {...usual}>
                        {day.usual !== null && money(day.usual)}
                      </td>
                    )}
                    <td role='cell' {...only}>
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
