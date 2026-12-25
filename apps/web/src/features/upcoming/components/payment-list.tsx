import type {RecurringSeriesDirection} from '@wisp/contracts';
import {CalendarDays, CircleAlert} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FittingText} from '@/components/core/fitting-text';
import {Fold} from '@/components/core/fold';
import {GroupHeading} from '@/components/core/group-heading';
import {SectionHeading} from '@/components/core/section-heading';
import {StateBlock} from '@/components/core/state-block';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {noDataYet} from '@/features/banking/utils/awaited-banks';
import {formatAmount, signed} from '@/features/banking/utils/recurring-format';
import {type MonthItem, itemAmount} from '@/features/banking/utils/recurring-month';
import {formatMoney} from '@/utils/money';

import {type Hint, priceHint} from '../utils/price-hint';
import {type KindSchedule, LATE_SECTION, groupBy, itemsOn} from '../utils/schedule';
import {
  dayName,
  lateDetail,
  leftOutLine,
  monthName,
  monthTitle,
  paymentsLabel,
  shortDay,
  signedTotal,
} from '../utils/words';
import {SeriesRow, type SeriesRows} from './series-row';

const NOTHING_DUE = {
  EXPENSE: 'No bills due in the next 30 days',
  INCOME: 'No income expected in the next 30 days',
} as const;
const NOT_COUNTED: Hint = {text: 'Not counted yet'};

type PaymentListProps = {
  direction: RecurringSeriesDirection;
  schedule: KindSchedule;
  today: string;
  currency: string | null;
  day: string | undefined;
  onAllDates: () => void;
  awaited: (item: MonthItem) => string[];
  rows: SeriesRows;
  lit: string | undefined;
  onLight: (date: string | undefined) => void;
};

function Group({
  title,
  heading = title,
  value,
  id,
  onLight,
  children,
}: {
  title: string;
  heading?: ReactNode;
  value?: string | false;
  id?: string;
  onLight?: (isLit: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className='scroll-mt-focus-room'
      onMouseEnter={() => onLight?.(true)}
      onMouseLeave={() => onLight?.(false)}
    >
      <GroupHeading title={heading} value={value} />
      <ul className='flex flex-col [&_button]:scroll-below-group'>{children}</ul>
    </section>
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
  lit,
  onLight,
}: PaymentListProps) {
  const {waiting, coming, later, paid, unconverted} = schedule;
  const total = (items: readonly MonthItem[]) => signedTotal(items, direction, currency);
  const late = schedule.late.filter(({date}) => date !== day);
  const itemRow = (item: MonthItem) => {
    const banks = awaited(item);
    const {series, date, kind, cents} = item;
    let detail: ReactNode = RECURRING_CADENCE_LABELS[series.cadence];
    if (kind === 'late') detail = lateDetail(date, today);
    else if (banks.length > 0) detail = <FittingText texts={noDataYet(banks)} />;
    return (
      <SeriesRow
        key={item.id}
        rows={rows}
        series={series}
        detail={detail}
        amount={itemAmount(item, currency)}
        hint={cents === null ? NOT_COUNTED : priceHint(series)}
        lit={lit === date}
      />
    );
  };
  const onDay = day ? itemsOn(schedule, day) : [];
  const done = direction === 'INCOME' ? 'Received' : 'Paid';

  return (
    <div className='flex flex-col gap-2.75'>
      {late.length > 0 && (
        <Group
          id={LATE_SECTION}
          title='Late'
          heading={
            <span className='flex items-center gap-1.5 text-attention'>
              <CircleAlert aria-hidden className='size-4.5 icon-stroke' />
              Late
            </span>
          }
          value={total(late)}
        >
          {late.map(itemRow)}
        </Group>
      )}
      {day ? (
        <section aria-label={dayName(day, today)}>
          <SectionHeading
            title={dayName(day, today)}
            action={
              <Button variant='text' onClick={onAllDates}>
                All dates
              </Button>
            }
          />
          <p className='pb-1 font-text text-detail text-ink-quiet tabular-nums'>
            {paymentsLabel(onDay.length)} · {total(onDay)}
          </p>
          <ul className='flex flex-col'>{onDay.map(itemRow)}</ul>
        </section>
      ) : (
        <>
          {[...groupBy([...waiting, ...coming], ({date}) => date)].map(([date, items]) => (
            <Group
              key={date}
              title={dayName(date, today)}
              value={items.length > 1 && total(items)}
              onLight={(isLit) => onLight(isLit ? date : undefined)}
            >
              {items.map(itemRow)}
            </Group>
          ))}
          {coming.length === 0 && (
            <StateBlock size='section' icon={<CalendarDays />} title={NOTHING_DUE[direction]} />
          )}
          {unconverted > 0 && (
            <p className='font-text text-detail text-pretty text-ink-quiet'>
              {leftOutLine(unconverted)}
            </p>
          )}
          <div>
            {later.length > 0 && (
              <Fold title='Later'>
                <div className='flex flex-col gap-2.75 pb-4'>
                  {later.map(({month, items, cents}) => (
                    <Group
                      key={month}
                      title={monthTitle(month, today)}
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
                            detail={`${RECURRING_CADENCE_LABELS[series.cadence]} · ${shortDay(date, today)}`}
                            amount={
                              isCounted
                                ? itemAmount(item, currency)
                                : signed(series, formatAmount(series))
                            }
                            hint={isCounted && item.cents === null ? NOT_COUNTED : each}
                          />
                        );
                      })}
                    </Group>
                  ))}
                </div>
              </Fold>
            )}
            {paid.length > 0 && (
              <Fold title={`${done} in ${monthName(today)}`} value={total(paid)}>
                <ul className='flex flex-col pb-4'>
                  {paid.map((item) => (
                    <SeriesRow
                      key={item.id}
                      rows={rows}
                      series={item.series}
                      detail={`${done} ${shortDay(item.date, today)}`}
                      amount={itemAmount(item, currency)}
                      hint={item.cents === null ? NOT_COUNTED : null}
                      look='paid'
                    />
                  ))}
                </ul>
              </Fold>
            )}
          </div>
        </>
      )}
    </div>
  );
}
