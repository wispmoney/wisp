import type {RecurringSeriesDirection} from '@wisp/contracts';
import {CalendarDays, CircleAlert} from 'lucide-react';

import {Button} from '@/components/core/button';
import {FittingText} from '@/components/core/fitting-text';
import {Fold} from '@/components/core/fold';
import {WordBone} from '@/components/core/line-bone';
import type {RowDetail} from '@/components/core/row';
import {StateBlock} from '@/components/core/state-block';
import {GroupBones} from '@/components/shared/group-bones';
import {useIsOutline} from '@/components/shared/use-outline';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {monthName} from '@/features/banking/utils/owner-months';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import {type MonthItem, itemAmount} from '@/features/banking/utils/recurring-month';
import {dayLabelSeenFrom} from '@/utils/day-labels';
import {DOT} from '@/utils/dotted';
import {groupBy} from '@/utils/group-by';
import {formatMoney} from '@/utils/money';

import {paidSinceAmount, paidSinceDetail} from '../utils/cancelling';
import {type Hint, priceHint} from '../utils/price-hint';
import {type Schedule, itemsOn} from '../utils/schedule';
import {dayName, lateDetail, leftOutLine, signedTotal} from '../utils/words';
import {PaidSinceAnswers, SayCancelled} from './cancelled-rows';
import {PaymentGroup} from './payment-group';
import {SeriesRow, type SeriesRows} from './series-row';

const NOTHING_DUE = {
  EXPENSE: 'No bills due in the next 30 days',
  INCOME: 'No income expected in the next 30 days',
} as const;
const DONE = {EXPENSE: 'Paid', INCOME: 'Received'} as const;
const ONE_PAYMENT = [1];
const NOT_COUNTED: Hint = {text: 'Not counted yet'};

function kindOf([first, ...others]: readonly MonthItem[]) {
  const direction = first?.series.direction;
  return others.every(({series}) => series.direction === direction) ? direction : undefined;
}

type PaymentListProps = {
  direction: RecurringSeriesDirection;
  schedule: Schedule;
  today: string;
  currency: string | null;
  day: string | undefined;
  onAllDates: () => void;
  awaited: (item: MonthItem) => string[];
  rows: SeriesRows;
  isLit: (item: MonthItem) => boolean;
  onLight: (by: 'pointer' | 'focus', item: MonthItem | undefined) => void;
  recalculating?: boolean;
};

export function ListBones({counts}: {counts: readonly number[]}) {
  const loads = !useIsOutline();
  return (
    <div role='status' aria-label='Loading your bills and income' aria-busy={loads || undefined}>
      <GroupBones counts={counts} />
    </div>
  );
}

export function PaymentList({
  direction,
  schedule,
  today,
  currency,
  day,
  onAllDates,
  awaited,
  rows,
  isLit,
  onLight,
  recalculating = false,
}: PaymentListProps) {
  const own = schedule[direction];
  const {paidSince, waiting, coming, later, paid, unconverted, isUpdating} = own;
  const late = own.late.filter(({date}) => date !== day);
  const total = (items: readonly MonthItem[]) => signedTotal(items, direction, currency);
  const isPaidTotalKnown = !recalculating || paid.every(({cents}) => cents !== null);
  const detailOf = (item: MonthItem): RowDetail => {
    if (item.kind === 'late') return {wholeDetail: lateDetail(item.date, today)};
    const banks = awaited(item);
    if (banks.length > 0) return {detail: <FittingText texts={noDataYet(banks)} />};
    return {detail: RECURRING_CADENCE_LABELS[item.series.cadence]};
  };
  const itemRow = (item: MonthItem) => {
    const {series, cents} = item;
    return (
      <SeriesRow
        key={item.id}
        rows={rows}
        series={series}
        {...detailOf(item)}
        amount={itemAmount(item, currency)}
        hint={cents === null && !recalculating ? NOT_COUNTED : priceHint(series)}
        lit={isLit(item)}
        onLight={(by, isOn) => onLight(by, isOn ? item : undefined)}
        action={
          item.kind === 'late' &&
          series.direction === 'EXPENSE' && <SayCancelled series={series} asOf={today} />
        }
      />
    );
  };
  const onDay = day ? itemsOn(schedule, day) : [];
  const dayKind = kindOf(onDay);
  const done = DONE[direction];
  const month = monthName(today, today);

  return (
    <div className='flex flex-col gap-2.75'>
      {paidSince.length > 0 && (
        <PaymentGroup
          title='Paid after you cancelled'
          icon={<CircleAlert aria-hidden />}
          tone='attention'
        >
          {paidSince.map((series) => (
            <SeriesRow
              key={series.key}
              rows={rows}
              series={series}
              detail={paidSinceDetail(series, today)}
              amount={paidSinceAmount(series)}
              action={<PaidSinceAnswers series={series} />}
            />
          ))}
        </PaymentGroup>
      )}
      {late.length > 0 && (
        <PaymentGroup
          title='Late'
          icon={<CircleAlert aria-hidden />}
          tone='attention'
          value={total(late)}
        >
          {late.map(itemRow)}
        </PaymentGroup>
      )}
      {day ? (
        <PaymentGroup
          title={dayName(day, today)}
          value={onDay.length > 1 && dayKind && signedTotal(onDay, dayKind, currency)}
          action={
            <Button variant='text' onClick={onAllDates}>
              All dates
            </Button>
          }
        >
          {onDay.map(itemRow)}
        </PaymentGroup>
      ) : (
        <>
          {[...groupBy([...waiting, ...coming], ({date}) => date)].map(([date, items]) => (
            <PaymentGroup
              key={date}
              title={dayName(date, today)}
              value={items.length > 1 && total(items)}
            >
              {items.map(itemRow)}
            </PaymentGroup>
          ))}
          {coming.length === 0 && isUpdating && <ListBones counts={ONE_PAYMENT} />}
          {coming.length === 0 && !isUpdating && (
            <StateBlock size='section' icon={<CalendarDays />} title={NOTHING_DUE[direction]} />
          )}
          {unconverted > 0 && (
            <p className='font-text text-detail text-pretty text-ink-quiet'>
              {leftOutLine(unconverted)}
            </p>
          )}
          {(later.length > 0 || paid.length > 0) && (
            <div>
              {later.length > 0 && (
                <Fold title='Later'>
                  <div className='flex flex-col gap-2.75 pb-4'>
                    {later.map(({month, items, cents}) => (
                      <PaymentGroup
                        key={month}
                        title={monthName(`${month}-01`, today)}
                        value={cents !== null && total(items)}
                      >
                        {items.map((item) => {
                          const {id, series, date} = item;
                          const isCounted = cents !== null;
                          const monthly = !isCounted && series.monthlyEquivalent;
                          const each = monthly
                            ? {text: `${formatMoney(monthly, currency)} a month`}
                            : null;
                          return (
                            <SeriesRow
                              key={id}
                              rows={rows}
                              series={series}
                              detail={`${RECURRING_CADENCE_LABELS[series.cadence]}${DOT}${dayLabelSeenFrom(date, today)}`}
                              amount={
                                isCounted
                                  ? itemAmount(item, currency)
                                  : signed(series, formatAmount(series))
                              }
                              hint={
                                isCounted && item.cents === null && !recalculating
                                  ? NOT_COUNTED
                                  : each
                              }
                            />
                          );
                        })}
                      </PaymentGroup>
                    ))}
                  </div>
                </Fold>
              )}
              {paid.length > 0 && (
                <Fold
                  title={`${done} in ${month}`}
                  value={
                    isPaidTotalKnown ? (
                      total(paid)
                    ) : (
                      <span data-sweeps>
                        <WordBone words='€1,000.00' />
                      </span>
                    )
                  }
                >
                  <ul className='flex flex-col pb-4'>
                    {paid.map((item) => (
                      <SeriesRow
                        key={item.id}
                        rows={rows}
                        series={item.series}
                        detail={`${done} ${dayLabelSeenFrom(item.date, today)}`}
                        amount={itemAmount(item, currency)}
                        hint={item.cents === null && !recalculating ? NOT_COUNTED : null}
                        look='paid'
                      />
                    ))}
                  </ul>
                </Fold>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
