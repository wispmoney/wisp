import type {RecurringSeriesDirection} from '@wisp/contracts';
import {type ReactNode, useEffect, useEffectEvent, useRef, useState} from 'react';

import {FittingText} from '@/components/core/fitting-text';
import {GroupHeading} from '@/components/core/group-heading';
import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {ScrollArea} from '@/components/core/scroll-area';
import {Tabs} from '@/components/core/tabs';
import {Total} from '@/components/core/total';
import {useWide} from '@/components/core/use-wide';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {cn} from '@/utils/cn';
import {rangeLabel} from '@/utils/day-labels';
import {longestOf, smallCents} from '@/utils/figure-text';
import {pageScroller} from '@/utils/page-scroller';

import type {RecurringSearch} from '../types/recurring-search';
import {rememberFirstDay, rememberedFirstDay} from '../utils/first-day';
import {type KindSchedule, LATE_SECTION, type Schedule, itemsOn, windowOf} from '../utils/schedule';
import {dayName, dayTotal, monthLine, monthName} from '../utils/words';
import {EstimatesNote} from './estimates-note';
import {PaymentList} from './payment-list';
import {PaymentsCalendar} from './payments-calendar';
import type {SeriesRows} from './series-row';
import {UpcomingFrame} from './upcoming-frame';
import type {TitleProps} from './upcoming-title';

const KINDS = [
  {value: 'EXPENSE', label: 'Bills'},
  {value: 'INCOME', label: 'Income'},
];
const SUMMARY = {
  EXPENSE: 'Bills in the next 30 days',
  INCOME: 'Income in the next 30 days',
} as const;
const BONES = [1, 2, 1, 1, 2, 1];

export type SchedulePageProps = {
  schedule: Schedule | undefined;
  currency: string | null;
  today: string;
  search: Pick<RecurringSearch, 'kind' | 'day'>;
  onShow: (next: Pick<RecurringSearch, 'kind' | 'day'>) => void;
  title: TitleProps;
  lateFrom: RecurringSeriesDirection | undefined;
  onLateShown: () => void;
  awaited: (item: MonthItem) => string[];
  rows: SeriesRows;
  hidesList: boolean;
  panel?: ReactNode;
};

function ListBones() {
  return (
    <div role='status' aria-label='Loading recurring payments' aria-busy>
      <div aria-hidden className='flex flex-col gap-2.75'>
        {BONES.map((count, index) => (
          <div key={index}>
            <GroupHeading title={<WordBone className='w-32' />} />
            <RowBones count={count} />
          </div>
        ))}
      </div>
    </div>
  );
}

function scrollToLate(wide: boolean) {
  const late = document.getElementById(LATE_SECTION);
  late?.focus({preventScroll: true});
  late?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: wide ? 'nearest' : 'start',
  });
}

function MonthLine({
  own,
  direction,
  today,
  currency,
}: {
  own: KindSchedule | undefined;
  direction: RecurringSeriesDirection;
  today: string;
  currency: string | null;
}) {
  const {whole, halves} = own
    ? monthLine(own, direction, today, currency)
    : {whole: undefined, halves: [0, 1]};
  const isNothingDue = own && !own.hasMonth;
  return (
    <div className='@container font-text text-meta text-ink-quiet tabular-nums max-wide:text-center'>
      <div className='min-h-lh @max-month-line:min-h-[2lh]'>
        {isNothingDue ? (
          <p className='text-pretty'>Nothing recurring is due in {monthName(today)}.</p>
        ) : (
          <>
            <div className='@max-month-line:hidden'>
              {whole ? (
                <FittingText texts={whole} />
              ) : (
                <WordBone className='w-64 max-wide:mx-auto' />
              )}
            </div>
            <div className='@month-line:hidden'>
              {halves.map((half, index) =>
                typeof half === 'number' ? (
                  <WordBone key={index} className='w-40 max-wide:mx-auto' />
                ) : (
                  <FittingText key={index} texts={half} />
                ),
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function SchedulePage({
  schedule,
  currency,
  today,
  search,
  onShow,
  title,
  lateFrom,
  onLateShown,
  awaited,
  rows,
  hidesList,
  panel,
}: SchedulePageProps) {
  const wide = useWide();
  const direction = search.kind === 'income' ? 'INCOME' : 'EXPENSE';
  const own = schedule?.[direction];
  const {from, to} = windowOf(today);
  const day = own && search.day && itemsOn(own, search.day).length > 0 ? search.day : undefined;
  const [lit, setLit] = useState<string>();
  const [remembered] = useState(() => rememberedFirstDay(today));
  const isInTime = useIsInTime('visit');
  const answered = schedule?.firstDay;
  const [readFrom, setReadFrom] = useState<string>();
  const expectedFirst = remembered ?? today;
  if (!answered && !isInTime && !readFrom) setReadFrom(expectedFirst);
  const starts = answered ? [answered, readFrom ?? answered].sort() : [expectedFirst];
  useEffect(() => {
    if (answered) rememberFirstDay(answered, today);
  }, [answered, today]);

  const showLate = useEffectEvent(() => {
    scrollToLate(wide);
    onLateShown();
  });
  const isLateShown = lateFrom === direction && own !== undefined && rows.openKey === null;
  useEffect(() => {
    if (isLateShown) showLate();
  }, [isLateShown]);

  const list = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const show = (next: Pick<RecurringSearch, 'kind' | 'day'>) => {
    const shown = pageScroller()?.getBoundingClientRect().bottom;
    if (list.current && shown)
      setRoom(Math.max(0, Math.ceil(shown - list.current.getBoundingClientRect().top)));
    setLit(undefined);
    onShow(next);
  };
  const calendar = useRef<HTMLDivElement>(null);
  const showAllDates = () => {
    calendar.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
    show({day: undefined});
  };

  const payments = own ? (
    <PaymentList
      direction={direction}
      schedule={own}
      today={today}
      currency={currency}
      day={day}
      onAllDates={showAllDates}
      awaited={awaited}
      rows={rows}
      lit={lit}
      onLight={setLit}
    />
  ) : (
    <ListBones />
  );
  const longest =
    schedule && currency
      ? longestOf(
          [schedule.EXPENSE, schedule.INCOME].map(({totalCents}) =>
            smallCents(totalCents / 100, currency),
          ),
        )
      : undefined;
  const onDay = own && day ? itemsOn(own, day) : [];

  return (
    <>
      <UpcomingFrame
        title={title}
        side={
          wide && (
            <ScrollArea
              key={`${direction} ${day}`}
              label='Expected payments'
              className={cn('-mx-3 max-h-side-height short:max-h-none', hidesList && 'invisible')}
              viewportClassName='px-3'
            >
              {payments}
            </ScrollArea>
          )
        }
      >
        <section aria-label={SUMMARY[direction]}>
          <div className='flex flex-col gap-x-6 wide:flex-row-reverse wide:items-center wide:justify-between'>
            <div className='max-wide:pt-3 wide:w-66 wide:max-w-[47%] wide:shrink-0'>
              <Tabs
                label='Kind'
                value={direction}
                onValueChange={(next) => {
                  if (next !== direction)
                    show({kind: next === 'INCOME' ? 'income' : undefined, day: undefined});
                }}
                items={KINDS}
              />
            </div>
            <div className='min-w-0 flex-1 max-wide:pt-6 max-wide:text-center wide:pt-4'>
              <div className='@container min-h-total content-center'>
                <Total
                  amount={own ? own.totalCents / 100 : null}
                  currency={currency ?? 'EUR'}
                  longest={longest}
                />
              </div>
            </div>
          </div>
          <div className='flex min-h-link items-center max-wide:justify-center'>
            {own ? (
              <EstimatesNote count={own.coming.length} from={from} to={to} />
            ) : (
              <WordBone className='w-44 text-meta' />
            )}
          </div>
          <MonthLine own={own} direction={direction} today={today} currency={currency} />
        </section>
        <h2 className='pt-6 font-display text-heading text-ink max-wide:sr-only'>
          {rangeLabel(from, to)}
        </h2>
        <div ref={calendar} className='pt-3 wide:pt-1'>
          <PaymentsCalendar
            schedule={schedule}
            direction={direction}
            currency={currency}
            from={starts[0]}
            to={to}
            today={today}
            chosen={own ? day : search.day}
            onChoose={(next) => show({day: next})}
            lit={lit}
            onLight={setLit}
            waits={!answered && isInTime}
          />
        </div>
        <p role='status' className='sr-only'>
          {day && `${dayName(day, today)}: ${dayTotal(onDay, direction, currency)}`}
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
      </UpcomingFrame>
      {panel}
    </>
  );
}
