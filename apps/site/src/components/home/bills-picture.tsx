import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';

import {Figure, FigureRoom} from '@/components/core/figure';
import {formatEstimate} from '@/features/banking/utils/recurring-format';
import {cn} from '@/utils/cn';

import {FIGURES_DAY, type homeFigures} from '../../home-figures';
import {centsInEuros, shortWeekday, weekdayInWords} from '../../words';
import {RowPiece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Bills = ReturnType<typeof homeFigures>['bills'];

const DAY_MS = 86_400_000;
const DAYS = Array.from({length: RECURRING_UPCOMING_DAYS}, (_, index) =>
  new Date(Date.parse(FIGURES_DAY) + index * DAY_MS).toISOString().slice(0, 10),
);

export const billInEuros = ({cents, isEstimate}: Pick<Bills[number], 'cents' | 'isEstimate'>) =>
  isEstimate ? formatEstimate(cents / 100, 'EUR') : centsInEuros(cents);

export const totalInEuros = (bills: Bills, cents: number) =>
  billInEuros({cents, isEstimate: bills.some(({isEstimate}) => isEstimate)});

export function BillsPicture({bills, billsTotal}: {bills: Bills; billsTotal: number}) {
  const total = totalInEuros(bills, billsTotal);
  const next = bills[0]!;
  return (
    <div>
      <div className='text-copy text-ink-quiet'>Due in the next {RECURRING_UPCOMING_DAYS} days</div>
      <FigureRoom longest={{text: total}} className='mt-0.5 text-ink'>
        <Figure size='figure' longest={{text: total}}>
          {total}
        </Figure>
      </FigureRoom>
      <div className='mt-4 mb-3.5 grid grid-cols-7 gap-1.5 text-center font-text text-day text-ink-quiet tabular-nums [--spacing-cell-mark:var(--spacing-site-day-mark)]'>
        {DAYS.slice(0, 7).map((day) => (
          <span key={day} className='pb-1 text-tick'>
            {shortWeekday(day)}
          </span>
        ))}
        {DAYS.map((day) => {
          const due = bills.findIndex(({date}) => date === day);
          const bill = bills[due];
          return (
            <span
              key={day}
              className={cn(
                'grid aspect-square place-items-center rounded-row',
                bill ? 'site-piece' : 'bg-site-day',
              )}
            >
              {bill ? (
                <span data-arrives style={startsAt(0.1 + due * 0.07)}>
                  <ShopMark {...bill} size='cell' />
                </span>
              ) : (
                Number(day.slice(8))
              )}
            </span>
          );
        })}
      </div>
      <RowPiece
        at={0.85}
        leading={<ShopMark {...next} />}
        title={next.name}
        detail={`Expected ${weekdayInWords(next.date)}`}
        value={billInEuros(next)}
      />
    </div>
  );
}
