import {ChevronDown, ChevronLeft, ChevronRight} from 'lucide-react';
import * as React from 'react';
import {DayPicker} from 'react-day-picker';

import {buttonVariants} from '@/components/ui/button';
import {cn} from '@/utils/cn';

export type CalendarProps = React.ComponentProps<typeof DayPicker> & {
  /** Spread the days across the container's width, with phone-sized rows below `md`. */
  fill?: boolean;
};

const dropdownClassName =
  'relative inline-flex h-7 max-sm:h-12 pointer-coarse:h-12 items-center rounded-md border border-input bg-background px-2 hover:bg-accent has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-ring';

const CELL =
  'text-center text-body p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md has-aria-[selected]:wash-selection has-aria-[selected]:hover:wash-selection-hover first:has-aria-[selected]:rounded-l-md last:has-aria-[selected]:rounded-r-md focus-within:relative focus-within:z-20';

function Calendar({
  className,
  classNames,
  fill = false,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('p-3', className)}
      classNames={{
        months: 'flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0',
        month: cn('space-y-4', fill && 'w-full'),
        caption:
          'flex justify-center pt-1 relative items-center max-sm:min-h-12 pointer-coarse:min-h-12',
        caption_label: 'flex items-center gap-1 text-body font-medium',
        caption_dropdowns: 'flex items-center justify-center gap-1',
        dropdown_month: dropdownClassName,
        dropdown_year: dropdownClassName,
        dropdown:
          'absolute inset-0 z-10 w-full cursor-pointer appearance-none bg-popover text-popover-foreground opacity-0',
        dropdown_icon: 'text-muted-foreground',
        vhidden: 'sr-only',
        nav: 'space-x-1 flex items-center',
        nav_button: cn(
          buttonVariants({variant: 'outline'}),
          'h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100',
        ),
        nav_button_previous: 'absolute left-1',
        nav_button_next: 'absolute right-1',
        table: 'w-full border-collapse space-y-1',
        head_row: cn('flex', fill && 'w-full'),
        head_cell: cn(
          'text-muted-foreground rounded-md font-normal text-body-small',
          fill ? 'flex-1' : 'w-9',
        ),
        row: 'flex w-full mt-2',
        day: cn(
          buttonVariants({variant: 'ghost'}),
          'p-0 font-normal aria-selected:opacity-100 max-sm:min-w-0 pointer-coarse:min-w-0',
          fill ? 'h-11 md:h-9 w-full focus-visible:-outline-offset-2' : 'h-9 w-9',
        ),
        // An inset outline would vanish on the Midnight fill of a range's ends.
        day_range_start: 'focus-visible:outline-offset-2!',
        day_range_end: 'day-range-end focus-visible:outline-offset-2!',
        day_selected:
          'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground',
        day_today: 'bg-accent text-accent-foreground',
        day_outside:
          'day-outside text-muted-foreground aria-selected:bg-transparent aria-selected:text-muted-foreground',
        day_disabled: 'text-muted-foreground opacity-50',
        day_range_middle: 'aria-selected:bg-transparent aria-selected:text-foreground',
        day_hidden: 'invisible',
        cell: cn(CELL, fill ? 'h-11 md:h-9 min-w-0 flex-1' : 'h-9 w-9'),
        ...classNames,
      }}
      components={{
        IconLeft: ({className, ...props}) => (
          <ChevronLeft className={cn('h-4 w-4', className)} {...props} />
        ),
        IconRight: ({className, ...props}) => (
          <ChevronRight className={cn('h-4 w-4', className)} {...props} />
        ),
        IconDropdown: ({className, ...props}) => (
          <ChevronDown className={cn('h-3.5 w-3.5', className)} {...props} />
        ),
      }}
      {...props}
    />
  );
}
Calendar.displayName = 'Calendar';

export {Calendar};
