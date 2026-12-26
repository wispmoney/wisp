import type {ReportPeriodQuery} from '@wisp/contracts';
import {ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';
import {useWide} from '@/components/core/use-wide';
import {WidestLabel} from '@/components/core/widest-label';

import {type ShownPeriod, besidePeriod, longestNames, shortName} from '../utils/shown-period';
import {PeriodChooser} from './period-chooser';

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
  const exists = ({start, end}: ShownPeriod) =>
    start <= today && (firstDate === undefined || end >= firstDate);
  const step = (direction: -1 | 1) => {
    const next = besidePeriod(period, direction, calendar);
    const prepare = (one: ShownPeriod) => exists(one) && onAboutToOpen(one);
    return {
      locked: !exists(next),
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
    <>
      <IconButton label={`Previous ${noun}`} icon={<ChevronLeft />} {...step(-1)} />
      <Button
        variant='soft'
        trailingIcon={<ChevronDown aria-hidden />}
        aria-haspopup='dialog'
        aria-label={`Period, ${nameOf(period)}`}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setIsOpen(true);
        }}
      >
        <WidestLabel labels={longestNames(period, nameOf, today)} className='text-center'>
          {nameOf(period)}
        </WidestLabel>
      </Button>
      <IconButton label={`Next ${noun}`} icon={<ChevronRight />} {...step(1)} />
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
    </>
  );
}
