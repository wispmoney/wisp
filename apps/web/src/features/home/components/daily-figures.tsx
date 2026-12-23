import {Link} from '@tanstack/react-router';
import type {ScopedSpendingPace} from '@wisp/contracts';
import type {MouseEvent} from 'react';

import {Layer} from '@/components/core/layer';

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

const CELL = 'py-2 pl-1.5 text-right tabular-nums';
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
  return (
    <Layer open={open} title='Daily figures' onClose={onClose} opener={opener}>
      <table className='w-full font-text text-detail text-ink' data-testid='daily-figures'>
        <caption className='sr-only'>Spending by day, with links to its transactions</caption>
        <thead className='text-ink-quiet'>
          <tr className='border-b border-rule'>
            <th scope='col' className='py-2 text-left font-normal'>
              Day
            </th>
            <th scope='col' className='py-2 text-right font-normal'>
              Through the day
            </th>
            {compared && (
              <th scope='col' className='py-2 text-right font-normal'>
                Usual
              </th>
            )}
            <th scope='col' className='py-2 text-right font-normal'>
              On the day
            </th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const links = spendingLinks(pace, day.date);
            return (
              <tr key={day.date} className='border-b border-rule'>
                <th scope='row' className='py-2 text-left font-normal'>
                  <span aria-hidden>{dayLabel(day.date)}</span>
                  <span className='sr-only'>{longDayLabel(day.date)}</span>
                </th>
                {day.through === null || day.only === null ? (
                  <td colSpan={compared ? 3 : 2} className='py-2 text-right text-ink-quiet'>
                    No data
                  </td>
                ) : (
                  <>
                    <td className={CELL}>
                      <Link
                        to='/transactions'
                        search={links.through}
                        onClick={follow(day.date, links.through)}
                        className={LINK}
                      >
                        {centsMoney(day.through, currency)}
                      </Link>
                    </td>
                    {compared && (
                      <td className={CELL}>
                        {day.usual === null ? '' : centsMoney(day.usual, currency)}
                      </td>
                    )}
                    <td className={CELL}>
                      <Link
                        to='/transactions'
                        search={links.only}
                        onClick={follow(day.date, links.only)}
                        className={LINK}
                      >
                        {centsMoney(day.only, currency)}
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
