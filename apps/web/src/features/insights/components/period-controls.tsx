import type {SpendingComparison} from '@wisp/contracts';
import {ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Separator} from '@/components/ui/separator';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {formatMonth} from '@/features/dashboard/utils/month';

import {type SpendingPeriod, comparisonName, shiftPeriod} from '../utils/spending-period';

type PeriodProps = {
  period: SpendingPeriod;
  /** Where the history starts, `YYYY-MM`; undefined until it is known. */
  firstMonth: string | undefined;
  today: string;
  onChange: (at: string) => void;
};

export function PeriodStepper({
  period,
  firstMonth,
  today,
  onChange,
  onAboutToChange,
}: PeriodProps & {
  /** Pointing at an arrow, or stepping once, says which period may come next. */
  onAboutToChange: (at: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const first = firstMonth?.slice(0, period.at.length);
  const step = (by: 1 | -1) => {
    const near = (steps: number) => {
      const at = shiftPeriod(period, by * steps);
      const exists = (!first || at >= first) && at <= today.slice(0, at.length);
      if (exists) onAboutToChange(at);
    };
    return {
      onPointerEnter: () => near(1),
      onFocus: () => near(1),
      onClick: () => {
        onChange(shiftPeriod(period, by));
        near(2);
      },
    };
  };
  return (
    <div className='flex min-w-0 items-center'>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Previous ${period.interval}`}
        disabled={first !== undefined && period.at <= first}
        {...step(-1)}
      >
        <ChevronLeft aria-hidden='true' />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {/* As wide as the longest month, so the arrows stay put while stepping. */}
          <Button variant='ghost' size='title' className='w-[11.5em]'>
            <span aria-live='polite' className='truncate'>
              <span className='@max-[16rem]:hidden'>{period.label}</span>
              {/* Large text on a small phone leaves no room for a long month's name. */}
              <span className='@min-[16rem]:hidden'>
                {period.interval === 'month' ? formatMonth(period.at, 'MMM yyyy') : period.label}
              </span>
            </span>
            <ChevronDown aria-hidden='true' className='text-muted-foreground @max-[16rem]:hidden' />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          variant='fitted'
          collisionPadding={16}
          aria-label='Choose a month or year'
          className='w-64 max-sm:w-72'
        >
          <ScrollArea
            type='auto'
            viewportProps={{className: 'max-h-(--radix-popover-content-available-height)'}}
          >
            <div className='p-2'>
              <PeriodChoices
                {...{period, firstMonth, today}}
                onChange={(at) => {
                  onChange(at);
                  setOpen(false);
                }}
              />
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
      <Button
        variant='ghost'
        size='icon'
        aria-label={`Next ${period.interval}`}
        disabled={period.running}
        {...step(1)}
      >
        <ChevronRight aria-hidden='true' />
      </Button>
    </div>
  );
}

const MONTHS = Array.from({length: 12}, (_, index) => String(index + 1).padStart(2, '0'));

function PeriodChoices({period, firstMonth, today, onChange}: PeriodProps) {
  const [year, setYear] = useState(Number(period.at.slice(0, 4)));
  const current = today.slice(0, 7);
  const firstYear = firstMonth && Number(firstMonth.slice(0, 4));
  return (
    <>
      <div className='flex items-center justify-between'>
        <Button
          variant='ghost'
          size='icon'
          aria-label='Previous year'
          disabled={!!firstYear && year <= firstYear}
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft aria-hidden='true' />
        </Button>
        <span aria-live='polite' className='text-body font-medium'>
          {year}
        </span>
        <Button
          variant='ghost'
          size='icon'
          aria-label='Next year'
          disabled={year >= Number(current.slice(0, 4))}
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight aria-hidden='true' />
        </Button>
      </div>
      <ToggleGroup
        type='single'
        variant='segment'
        size='segment'
        aria-label='Month or year'
        className='mt-1 grid grid-cols-3'
        value={period.at}
        // Picking the shown one again keeps it.
        onValueChange={(at) => onChange(at || period.at)}
      >
        {MONTHS.map((month) => {
          const at = `${year}-${month}`;
          return (
            <ToggleGroupItem
              key={month}
              value={at}
              aria-label={formatMonth(at)}
              disabled={at > current || (firstMonth !== undefined && at < firstMonth)}
            >
              {formatMonth(at, 'MMM')}
            </ToggleGroupItem>
          );
        })}
        <Separator className='col-span-3 my-1' />
        <ToggleGroupItem value={String(year)} className='col-span-3'>
          All of {year}
        </ToggleGroupItem>
      </ToggleGroup>
    </>
  );
}

/** What a figure is compared with, as the word that ends its sentence; pressing it changes it. */
export function ComparisonMenu({
  period,
  value,
  onChange,
}: {
  period: SpendingPeriod;
  value: SpendingComparison;
  onChange: (comparison: SpendingComparison) => void;
}) {
  const {interval} = period;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant='ghost'
          size='inline'
          aria-label={`Compared with ${comparisonName(period, value)}. Change`}
        >
          {comparisonName(period, value)}
          <ChevronDown aria-hidden='true' className='text-muted-foreground' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start'>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as SpendingComparison)}
        >
          <DropdownMenuRadioItem value='usual'>Usual {interval}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='previous'>Previous {interval}</DropdownMenuRadioItem>
          {interval === 'month' && (
            <DropdownMenuRadioItem value='lastYear'>Same month last year</DropdownMenuRadioItem>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
