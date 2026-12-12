import type {BreakdownInterval, SpendingComparison} from '@wisp/contracts';
import {ChevronLeft, ChevronRight} from 'lucide-react';

import {Button} from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';

import {type SpendingPeriod, inInterval, shiftPeriod} from '../utils/spending-period';

const STEP = 'max-sm:size-11 pointer-coarse:size-11';

export function PeriodStepper({
  period,
  firstMonth,
  onChange,
}: {
  period: SpendingPeriod;
  /** Where the history starts, `YYYY-MM`; undefined until it is known. */
  firstMonth: string | undefined;
  onChange: (at: string) => void;
}) {
  const first = firstMonth?.slice(0, period.at.length);
  return (
    <div className='-ml-2 flex max-w-full items-center'>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Previous ${period.interval}`}
        disabled={first !== undefined && period.at <= first}
        onClick={() => onChange(shiftPeriod(period, -1))}
        className={STEP}
      >
        <ChevronLeft aria-hidden='true' />
      </Button>
      {/* As wide as the longest month where that fits, so the arrows stay put while stepping. */}
      <span aria-live='polite' className='w-[9.5em] min-w-0 text-center text-body font-medium'>
        {period.label}
      </span>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Next ${period.interval}`}
        disabled={period.running}
        onClick={() => onChange(shiftPeriod(period, 1))}
        className={STEP}
      >
        <ChevronRight aria-hidden='true' />
      </Button>
    </div>
  );
}

export function IntervalToggle({
  period,
  today,
  onChange,
}: {
  period: SpendingPeriod;
  today: string;
  onChange: (at: string) => void;
}) {
  return (
    <ToggleGroup
      type='single'
      variant='segment'
      size='segment'
      value={period.interval}
      onValueChange={(next) => {
        if (next) onChange(inInterval(period, next as BreakdownInterval, today));
      }}
      aria-label='Period'
    >
      <ToggleGroupItem value='month'>Month</ToggleGroupItem>
      <ToggleGroupItem value='year'>Year</ToggleGroupItem>
    </ToggleGroup>
  );
}

export function ComparisonSelect({
  interval,
  value,
  onChange,
}: {
  interval: BreakdownInterval;
  value: SpendingComparison;
  onChange: (comparison: SpendingComparison) => void;
}) {
  return (
    <div className='flex flex-wrap items-center gap-2 text-body-small text-muted-foreground sm:ml-auto'>
      <span aria-hidden='true' className='whitespace-nowrap'>
        Compare with
      </span>
      <Select value={value} onValueChange={(next) => onChange(next as SpendingComparison)}>
        <SelectTrigger aria-label='Compare with' className='w-auto shrink-0 gap-2 text-foreground'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='usual'>Usual {interval}</SelectItem>
          <SelectItem value='previous'>Previous {interval}</SelectItem>
          {interval === 'month' && <SelectItem value='lastYear'>Same month last year</SelectItem>}
        </SelectContent>
      </Select>
    </div>
  );
}
