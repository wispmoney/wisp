import {RECURRING_UPCOMING_DAYS} from '@wisp/contracts';

import {calendarWeeks} from '@/components/core/calendar-weeks';
import {Figure, FigureRoom} from '@/components/core/figure';
import {WeekDays} from '@/components/core/week-days';
import {formatEstimate} from '@/features/banking/utils/recurring-format';
import {daysAfter} from '@/utils/calendar-days';
import {cn} from '@/utils/cn';

import {FIGURES_DAY, type homeFigures} from '../../home-figures';
import {centsInEuros, weekdayInWords} from '../../words';
import {RowPiece, ShopMark} from './piece';
import {startsAt} from './starts-at';

type Bills = ReturnType<typeof homeFigures>['bills'];

const LAST_DAY = daysAfter(FIGURES_DAY, RECURRING_UPCOMING_DAYS - 1);
const {weeks: WEEKS} = calendarWeeks({
  rows: {late: []},
  today: FIGURES_DAY,
  to: LAST_DAY,
  isWide: false,
});
const isShown = (day: string) => day >= FIGURES_DAY && day <= LAST_DAY;

export const billInEuros = ({cents, isEstimate}: Pick<Bills[number], 'cents' | 'isEstimate'>) =>
  isEstimate ? formatEstimate(cents / 100, 'EUR') : centsInEuros(cents);

export const totalInEuros = (bills: Bills, cents: number) =>
  billInEuros({cents, isEstimate: bills.some(({isEstimate}) => isEstimate)});

type BillsPictureProps = Pick<ReturnType<typeof homeFigures>, 'bills' | 'nextBill' | 'billsTotal'>;

export function BillsPicture({bills, nextBill, billsTotal}: BillsPictureProps) {
  const total = totalInEuros(bills, billsTotal);
  return (
    <div>
      <div className='text-copy text-ink-quiet'>Due in the next {RECURRING_UPCOMING_DAYS} days</div>
      <FigureRoom longest={{text: total}} className='mt-0.5 text-ink'>
        <Figure size='figure' longest={{text: total}}>
          {total}
        </Figure>
      </FigureRoom>
      <div className='mt-2.5 font-text'>
        <WeekDays />
      </div>
      <div className='mb-3.5 grid grid-cols-7 gap-1.5 text-center font-text text-day text-ink-quiet tabular-nums'>
        {WEEKS.flat().map((day) => {
          if (!isShown(day)) return <span key={day} />;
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
                  <ShopMark {...bill} size='due' />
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
        leading={<ShopMark {...nextBill} />}
        title={nextBill.name}
        detail={`Expected ${weekdayInWords(nextBill.date)}`}
        value={billInEuros(nextBill)}
      />
    </div>
  );
}
