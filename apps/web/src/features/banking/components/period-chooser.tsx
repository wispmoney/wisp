import {PERIOD_INTERVALS, type PeriodInterval, type ReportPeriodQuery} from '@wisp/contracts';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {type FormEvent, useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {DateField} from '@/components/core/field';
import {FieldPair} from '@/components/core/field-pair';
import {IconButton} from '@/components/core/icon-button';
import {Layer} from '@/components/core/layer';
import {Tabs} from '@/components/core/tabs';
import {WidestLabel} from '@/components/core/widest-label';
import {cn} from '@/utils/cn';
import {datedRangeLabel, dayLabel} from '@/utils/day-labels';

import {
  type DayRange,
  RANGE_PROBLEMS,
  neighbour,
  periodAround,
  rangeProblem,
} from '../utils/report-period';

const LENGTHS = {
  week: 'Week',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
  custom: 'Custom',
} as const satisfies Record<PeriodInterval, string>;

const TABS = PERIOD_INTERVALS.map((value) => ({value, label: LENGTHS[value]}));

type PeriodChooserProps = {
  open: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  today: string;
  startDay: number;
  value: ReportPeriodQuery;
  onChoose: (period: ReportPeriodQuery) => void;
};

const {missing, ...otherProblems} = RANGE_PROBLEMS;
const PROBLEM_ROOM = [missing, ...Object.values(otherProblems)] as const;
const LONGEST_RANGE = '28 Sep 2025 – 28 Sep 2026';

type Draft = {
  interval: PeriodInterval;
  day: string;
  custom: DayRange | null;
  ownRange: boolean;
};

const earlier = (one: string, other: string) => (one < other ? one : other);

function draftOf(
  {interval, period, to}: ReportPeriodQuery,
  today: string,
  startDay: number,
): Draft {
  if (interval !== 'custom') {
    const {to: end} = periodAround(interval, period, startDay);
    return {interval, day: earlier(end, today), custom: null, ownRange: false};
  }
  const custom = {from: period, to: to ?? period};
  return {interval, day: earlier(custom.to, today), custom, ownRange: true};
}

export function PeriodChooser({
  open,
  opener,
  onClose,
  today,
  startDay,
  value,
  onChoose,
}: PeriodChooserProps) {
  const [draft, setDraft] = useState(() => draftOf(value, today, startDay));
  const [showsProblem, setShowsProblem] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(draftOf(value, today, startDay));
      setShowsProblem(false);
    }
  }
  const formId = useId();
  const back = useRef<HTMLButtonElement>(null);
  const {interval, day, ownRange} = draft;
  const isCustom = interval === 'custom';

  const rangeIn = (length: PeriodInterval): DayRange => {
    if (length !== 'custom') return periodAround(length, day, startDay);
    if (draft.custom) return draft.custom;
    const {from, to} = rangeIn(interval);
    return {from, to: earlier(to, today)};
  };
  const range = rangeIn(interval);
  const problem = isCustom ? rangeProblem(range, today) : null;
  const next = problem ? null : neighbour(interval, range, 1, startDay);
  const canGoOn = next !== null && next.from <= today;
  const isRunning = !problem && range.from <= today && range.to >= today;
  const label = problem ? 'Choose the days' : datedRangeLabel(range.from, range.to, today);

  const goTo = (to: DayRange) =>
    setDraft({
      interval,
      day: earlier(to.to, today),
      custom: isCustom ? to : draft.custom,
      ownRange: isCustom || ownRange,
    });
  const changeLength = (length: PeriodInterval) => {
    setShowsProblem(false);
    const kept = ownRange ? draft.custom : null;
    setDraft({
      interval: length,
      day,
      custom: length === 'custom' ? rangeIn('custom') : kept,
      ownRange,
    });
  };
  const editDays = (days: Partial<DayRange>) => {
    const custom = {...range, ...days};
    setShowsProblem(false);
    setDraft({
      interval,
      day: rangeProblem(custom, today) ? day : earlier(custom.to, today),
      custom,
      ownRange: true,
    });
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (problem) {
      setShowsProblem(true);
      const field = event.currentTarget.elements.namedItem(problem.field);
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    onChoose(
      isCustom ? {interval, period: range.from, to: range.to} : {interval, period: range.from},
    );
    onClose();
  };
  const wrong = showsProblem ? problem : null;
  const dayField = (field: 'from' | 'to', name: string, wrongField: object) => (
    <DateField
      name={field}
      label={name}
      value={range[field]}
      {...(wrong?.field === field && wrongField)}
      onChange={(event) => editDays({[field]: event.target.value})}
      onBlur={() => setShowsProblem(true)}
    />
  );

  return (
    <Layer
      open={open}
      title='Period'
      opener={opener}
      onClose={onClose}
      footer={
        <Button type='submit' form={formId}>
          <WidestLabel holdsHeight labels={[`Show ${LONGEST_RANGE}`]}>
            {problem ? 'Show these days' : `Show ${label}`}
          </WidestLabel>
        </Button>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={submit}
        className='flex flex-col gap-3 pt-1 font-text text-ink'
      >
        <Tabs
          wraps
          label='Length'
          value={interval}
          onValueChange={(length) => changeLength(length as PeriodInterval)}
          items={TABS}
        />
        <div className='flex items-center gap-1'>
          <IconButton
            ref={back}
            label='Previous period'
            icon={<ChevronLeft />}
            locked={!!problem}
            onClick={() => goTo(neighbour(interval, range, -1, startDay))}
          />
          <p
            role='status'
            className='min-w-0 flex-1 text-center text-choice text-balance tabular-nums'
          >
            <WidestLabel holdsHeight labels={[LONGEST_RANGE]}>
              {label}
            </WidestLabel>
          </p>
          <IconButton
            label='Next period'
            icon={<ChevronRight />}
            locked={!canGoOn}
            onClick={() => goTo(next!)}
          />
        </div>
        <div className='grid min-h-link items-center justify-items-center text-detail text-ink-quiet'>
          {isRunning && <p>{`So far, through ${dayLabel(today)}`}</p>}
          {!isRunning && !isCustom && (
            <Button
              variant='text'
              onClick={() => {
                back.current!.focus();
                setDraft({...draft, day: today});
              }}
            >
              {`Current ${interval}`}
            </Button>
          )}
        </div>
        <div className={cn(!isCustom && 'invisible')}>
          <FieldPair holds='dates' failure={{text: wrong?.text, room: PROBLEM_ROOM}}>
            {(wrongField) => (
              <>
                {dayField('from', 'From', wrongField)}
                {dayField('to', 'To', wrongField)}
              </>
            )}
          </FieldPair>
        </div>
      </form>
    </Layer>
  );
}
