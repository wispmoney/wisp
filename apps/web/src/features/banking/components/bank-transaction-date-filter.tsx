import {useNavigate} from '@tanstack/react-router';
import {parseISO, startOfYear, subYears} from 'date-fns';
import {Check} from 'lucide-react';
import {
  type ChangeEvent,
  Children,
  type ReactElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
} from 'react';
import {DateRange, type DropdownProps} from 'react-day-picker';

import {FilterPaneScroll} from '@/components/shared/filter-menu';
import {Calendar} from '@/components/ui/calendar';
import {CHOICE_LIST, SHEET_CHOICE_ROW} from '@/components/ui/choice-list';
import {Select, SelectContent, SelectItem, SelectTrigger} from '@/components/ui/select';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

import {BankTransactionFilterParams} from '../types/bank-transaction';
import {
  DATE_FILTER_HISTORY_YEARS,
  DATE_FILTER_PRESETS,
  findDateFilterPreset,
} from '../utils/date-filter-presets';

/**
 * The calendar's month or year as the app's own select on a desktop; phones keep the system picker, which is easier
 * to spin through there.
 */
function CalendarSelect({value, onChange, children, 'aria-label': label}: DropdownProps) {
  const options = Children.toArray(children).filter(
    (child): child is ReactElement<{value: string | number; children: React.ReactNode}> =>
      isValidElement(child),
  );
  const current = options.find((option) => String(option.props.value) === String(value));
  return (
    <Select
      value={String(value)}
      onValueChange={(next) =>
        onChange?.({target: {value: next}} as unknown as ChangeEvent<HTMLSelectElement>)
      }
    >
      <SelectTrigger
        aria-label={label?.replace(/:\s*$/, '')}
        className='h-8 w-auto gap-1.5 px-2.5 font-medium'
      >
        {current?.props.children}
      </SelectTrigger>
      <SelectContent className='max-h-72'>
        {options.map((option) => (
          <SelectItem key={String(option.props.value)} value={String(option.props.value)}>
            {option.props.children}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function BankTransactionDateFilter({
  filters,
  today: day,
}: {
  filters: BankTransactionFilterParams;
  /** The page's `useLocalDate()` day. */
  today: string;
}) {
  const isMobile = useIsMobile();
  const navigate = useNavigate({from: '/transactions/'});
  const today = parseISO(day);
  const [month, setMonth] = useState(() => filters.date?.from ?? today);
  const [customChosen, setCustomChosen] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);
  // The calendar opens under the last option, below what a short panel shows.
  useEffect(() => {
    if (customChosen) calendarRef.current?.scrollIntoView({block: 'nearest'});
  }, [customChosen]);

  const handleSelect = async (range: DateRange | undefined) => {
    const date = range?.from ? {from: range.from, to: range.to} : undefined;
    await navigate({
      search: (prev) => ({...prev, date}),
    });
  };

  const preset = customChosen ? undefined : findDateFilterPreset(filters.date, today);
  const isCustom = customChosen || (!preset && Boolean(filters.date?.from ?? filters.date?.to));
  const options = [
    ...DATE_FILTER_PRESETS.map(({label, getRange}) => ({
      label,
      isChosen: label === preset?.label,
      choose: () => {
        const range = getRange(today);
        setCustomChosen(false);
        setMonth(range.from);
        void handleSelect(range);
      },
    })),
    {label: 'Custom', isChosen: isCustom, choose: () => setCustomChosen(true)},
  ];

  return (
    <FilterPaneScroll>
      <div role='radiogroup' aria-label='Date range' className={CHOICE_LIST}>
        {options.map(({label, isChosen, choose}) => (
          <button
            key={label}
            type='button'
            role='radio'
            aria-checked={isChosen}
            onClick={choose}
            className={cn(SHEET_CHOICE_ROW, 'flex items-center justify-between')}
          >
            {label}
            {isChosen && <Check aria-hidden='true' className='size-4 text-primary' />}
          </button>
        ))}
      </div>
      {isCustom && (
        <div
          ref={calendarRef}
          className='mt-2 overflow-hidden rounded-md border bg-background'
          data-testid='bank-transaction-mobile-calendar'
        >
          <Calendar
            className='w-full'
            fill
            mode='range'
            captionLayout='dropdown-buttons'
            weekStartsOn={1}
            fromDate={startOfYear(subYears(today, DATE_FILTER_HISTORY_YEARS))}
            toDate={today}
            today={today}
            month={month}
            onMonthChange={setMonth}
            selected={filters.date as DateRange | undefined}
            onSelect={handleSelect}
            disabled={{after: today}}
            components={isMobile ? undefined : {Dropdown: CalendarSelect}}
          />
        </div>
      )}
    </FilterPaneScroll>
  );
}
