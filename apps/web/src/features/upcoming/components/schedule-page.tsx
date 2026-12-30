import type {RecurringSeriesDirection} from '@wisp/contracts';
import {type ReactNode, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {PageSwitch} from '@/components/core/page-switch';
import {ScrollArea} from '@/components/core/scroll-area';
import type {PanelPlace} from '@/components/core/side-place';
import {Total, TotalBone} from '@/components/core/total';
import {useWide} from '@/components/core/use-wide';
import {MessageAbove} from '@/components/shared/lone-message';
import {Outline} from '@/components/shared/outline';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {longestOf, smallCents} from '@/utils/figure-text';
import {roomToStay} from '@/utils/page-scroller';

import {useCalendarRows} from '../hooks/use-calendar-rows';
import {useLights} from '../hooks/use-lights';
import {
  KIND_PLACE,
  NOTE_PLACE,
  PAYMENTS_IN_A_DAY,
  SUMMARY_ROW,
  TOTAL_PLACE,
  TOTAL_ROOM,
} from '../schedule-look';
import type {RecurringSearch} from '../types/recurring-search';
import {type KindSchedule, type Schedule, itemsOn} from '../utils/schedule';
import {windowOf} from '../utils/window';
import {dayName, spokenPayments} from '../utils/words';
import {ListBones, PaymentList} from './payment-list';
import {PaymentsCalendar} from './payments-calendar';
import type {SeriesRows} from './series-row';
import {TotalNote} from './total-note';
import {UpcomingFrame} from './upcoming-frame';
import type {TitleProps} from './upcoming-title';

const KINDS = [
  {value: 'EXPENSE', label: 'Bills'},
  {value: 'INCOME', label: 'Income'},
] as const;
const SUMMARY = {
  EXPENSE: 'Bills in the next 30 days',
  INCOME: 'Income in the next 30 days',
} as const;

type SchedulePageProps = {
  failure: Failure | undefined;
  isOutline?: boolean;
  message?: ReactNode;
  recalculating?: boolean;
  waitsForMessage?: boolean;
  schedule: Schedule | undefined;
  currency: string | null;
  today: string;
  search: Pick<RecurringSearch, 'kind' | 'day'>;
  onShow: (next: Pick<RecurringSearch, 'kind' | 'day'>) => void;
  title: TitleProps;
  awaited: (item: MonthItem) => string[];
  rows: SeriesRows;
  side: PanelPlace;
  panel?: ReactNode;
};

const alertOf = ({late, paidSince}: KindSchedule) =>
  [
    late.length > 0 && `${late.length} late`,
    paidSince.length > 0 && `${paidSince.length} paid after you cancelled`,
  ]
    .filter(Boolean)
    .join(', ') || undefined;

function SummaryNote({
  schedule,
  direction,
}: {
  schedule: KindSchedule | undefined;
  direction: RecurringSeriesDirection;
}) {
  if (!schedule) return <WordBone className='w-44 text-meta' />;
  if (schedule.isUpdating)
    return (
      <p role='status' className='font-text text-meta text-ink-quiet'>
        Updating this figure
      </p>
    );
  return <TotalNote count={schedule.coming.length} direction={direction} />;
}

export function SchedulePage({
  failure,
  isOutline = false,
  message,
  recalculating = false,
  waitsForMessage = false,
  schedule,
  currency,
  today,
  search,
  onShow,
  title,
  awaited,
  rows,
  side,
  panel,
}: SchedulePageProps) {
  const wide = useWide();
  const direction = search.kind === 'income' ? 'INCOME' : 'EXPENSE';
  const own = schedule?.[direction];
  const {to} = windowOf(today);
  const day =
    schedule && search.day && itemsOn(schedule, search.day).length > 0 ? search.day : undefined;
  const {lit, light, keepOnlyDays} = useLights();
  const calendarRows = useCalendarRows(schedule, today);

  const list = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const show = (next: Pick<RecurringSearch, 'kind' | 'day'>) => {
    setRoom(roomToStay(list.current));
    keepOnlyDays();
    onShow(next);
  };
  const calendar = useRef<HTMLDivElement>(null);
  const showAllDates = () => {
    const days = calendar.current!;
    const pressed = days.querySelector<HTMLElement>(`[data-day="${day}"]`);
    (pressed ?? days.querySelector<HTMLElement>('[data-day][tabindex="0"]'))?.focus();
    show({day: undefined});
  };

  const payments = schedule ? (
    <PaymentList
      direction={direction}
      schedule={schedule}
      today={today}
      currency={currency}
      day={day}
      onAllDates={showAllDates}
      awaited={awaited}
      rows={rows}
      isLit={({id, date}) => (lit?.id ? lit.id === id : lit?.date === date)}
      onLight={(by, item) => light(by, item && {id: item.id, date: item.date})}
      recalculating={recalculating}
    />
  ) : (
    <ListBones counts={PAYMENTS_IN_A_DAY} />
  );
  const longest =
    schedule && currency
      ? longestOf(
          [schedule.EXPENSE, schedule.INCOME].map(({totalCents}) =>
            smallCents(totalCents / 100, currency),
          ),
        )
      : undefined;
  const kinds = KINDS.map(({value, label}) => {
    const own = value === direction ? undefined : schedule?.[value];
    return {value, label, alert: own && alertOf(own)};
  });
  const drawn = (part: ReactNode) => (isOutline ? <Outline>{part}</Outline> : part);
  const waitsForTotal =
    !schedule || isOutline || waitsForMessage || (recalculating && currency === null);

  return (
    <>
      <UpcomingFrame
        title={failure ? undefined : title}
        panel={side}
        side={
          wide &&
          !failure &&
          drawn(
            <ScrollArea
              key={`${direction} ${day}`}
              isBesidePage
              label='Expected payments'
              className='-mx-3 max-h-side-height short:max-h-none'
              viewportClassName='px-3'
            >
              {payments}
            </ScrollArea>,
          )
        }
      >
        {failure ? (
          <FailedLoad size='page' title="Couldn't load your bills and income" failure={failure} />
        ) : (
          <>
            <MessageAbove>{message}</MessageAbove>
            {drawn(
              <div
                data-sweeps={recalculating || undefined}
                className={cn(waitsForMessage && 'only-bones')}
              >
                <section aria-label={SUMMARY[direction]}>
                  <div className={SUMMARY_ROW}>
                    <div data-stands className={KIND_PLACE}>
                      <PageSwitch
                        label='Kind'
                        canAlert
                        value={direction}
                        onValueChange={(next) => {
                          if (next !== direction)
                            show({kind: next === 'INCOME' ? 'income' : undefined, day: undefined});
                        }}
                        items={kinds}
                      />
                    </div>
                    <div className={TOTAL_PLACE}>
                      <div className={TOTAL_ROOM}>
                        {waitsForTotal ? (
                          <TotalBone />
                        ) : (
                          <Total
                            amount={own && !own.isUpdating ? own.totalCents / 100 : null}
                            currency={currency ?? 'EUR'}
                            longest={longest}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                  <div className={NOTE_PLACE}>
                    <SummaryNote schedule={own} direction={direction} />
                  </div>
                </section>
                <div ref={calendar} className='pt-3'>
                  <PaymentsCalendar
                    schedule={schedule}
                    direction={direction}
                    currency={currency}
                    rows={calendarRows}
                    to={to}
                    today={today}
                    chosen={schedule ? day : search.day}
                    onChoose={(next) => show({day: next})}
                    lit={lit?.date}
                    onLight={(by, date) => light(by, date ? {date} : undefined)}
                    waits={!schedule && !isOutline}
                  />
                </div>
                <p role='status' className='sr-only'>
                  {schedule &&
                    day &&
                    `${dayName(day, today)}: ${spokenPayments(itemsOn(schedule, day), currency)}`}
                </p>
                {!wide && (
                  <div
                    ref={list}
                    key={`${direction} ${day}`}
                    className='pt-4'
                    style={{minHeight: room || undefined}}
                  >
                    {payments}
                  </div>
                )}
              </div>,
            )}
          </>
        )}
      </UpcomingFrame>
      {panel}
    </>
  );
}
