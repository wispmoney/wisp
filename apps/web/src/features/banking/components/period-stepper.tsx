import type {ReportPeriodQuery} from '@wisp/contracts';
import {ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';
import {useWide} from '@/components/core/use-wide';
import {WidestLabel} from '@/components/core/widest-label';

import {
  LONGEST_PHONE_RANGES,
  type ShownPeriod,
  besidePeriod,
  longestNames,
  monthNames,
  phoneName,
  shortName,
} from '../utils/shown-period';
import {PeriodChooser} from './period-chooser';

export const PERIOD_BUTTON = 'period';

const inTwoLines = (name: string) => name.replace(' – ', ' –\n');

const PhonePeriod = ({name}: {name: string}) => {
  const [from, to] = name.split(' – ');
  return (
    <span className='block w-0 min-w-full *:whitespace-nowrap'>
      {to ? (
        <>
          <span>{from} –</span> <span>{to}</span>
        </>
      ) : (
        <span>{from}</span>
      )}
    </span>
  );
};

export function PeriodRoom({
  wide,
  period,
  today,
  children,
}: {
  wide: boolean;
  period: ShownPeriod;
  today: string;
  children: ReactNode;
}) {
  if (wide)
    return (
      <WidestLabel labels={longestNames(period, ({name}) => name, today)} className='text-center'>
        {children}
      </WidestLabel>
    );
  return (
    <WidestLabel labels={monthNames(period, shortName, today)} className='text-center'>
      <WidestLabel labels={LONGEST_PHONE_RANGES.map(inTwoLines)} inLines>
        {children}
      </WidestLabel>
    </WidestLabel>
  );
}

export function PeriodStepper({
  period,
  today,
  startDay,
  firstDate,
  onPeriod,
  onAboutToOpen,
}: {
  period: ShownPeriod;
  today: string;
  startDay: number;
  firstDate: string | undefined;
  onPeriod: (period: ReportPeriodQuery) => void;
  onAboutToOpen: (period: ShownPeriod) => void;
}) {
  const wide = useWide();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const calendar = {today, startDay};
  const hasStarted = ({start}: ShownPeriod) => start <= today;
  const reachesData = ({end}: ShownPeriod) => firstDate === undefined || end >= firstDate;
  const step = (direction: -1 | 1) => {
    const next = besidePeriod(period, direction, calendar);
    const prepare = (one: ShownPeriod) => hasStarted(one) && reachesData(one) && onAboutToOpen(one);
    return {
      locked: direction === -1 ? !reachesData(next) : !hasStarted(next),
      onPointerEnter: () => prepare(next),
      onFocus: () => prepare(next),
      onClick: () => {
        onPeriod(next.query);
        prepare(besidePeriod(next, direction, calendar));
      },
    };
  };
  const noun = period.interval === 'custom' ? 'period' : period.interval;
  const nameOf = wide ? ({name}: ShownPeriod) => name : shortName;
  return (
    <div className='flex items-center max-wide:-ml-step-bleed'>
      <IconButton label={`Previous ${noun}`} icon={<ChevronLeft />} variant='step' {...step(-1)} />
      <Button
        variant='period'
        trailingIcon={<ChevronDown aria-hidden />}
        aria-haspopup='dialog'
        data-report-opener={PERIOD_BUTTON}
        aria-label={`Period, ${nameOf(period)}`}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setIsOpen(true);
        }}
      >
        <PeriodRoom {...{wide, period, today}}>
          {wide ? period.name : <PhonePeriod name={phoneName(period)} />}
        </PeriodRoom>
      </Button>
      <IconButton label={`Next ${noun}`} icon={<ChevronRight />} variant='step' {...step(1)} />
      <span aria-live='polite' className='sr-only'>
        {period.name}
      </span>
      <PeriodChooser
        open={isOpen}
        opener={opener}
        onClose={() => setIsOpen(false)}
        today={today}
        startDay={startDay}
        value={period.query}
        onChoose={onPeriod}
      />
    </div>
  );
}
