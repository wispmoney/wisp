import {useNavigate} from '@tanstack/react-router';
import {parseISO, startOfYear, subYears} from 'date-fns';
import {
  type ChangeEvent,
  Children,
  type ReactElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {DropdownProps} from 'react-day-picker';

import {FilterPaneScroll} from '@/components/shared/filter-menu';
import {PickOneList, type PickOneOption} from '@/components/shared/pick-one-list';
import {Calendar} from '@/components/ui/calendar';
import {Select, SelectContent, SelectItem, SelectTrigger} from '@/components/ui/select';
import {localDate} from '@/features/dashboard/utils/month';
import {useIsMobile} from '@/hooks/use-is-mobile';

import {BankTransactionFilterParams} from '../types/bank-transaction';
import {
  DATE_FILTER_HISTORY_YEARS,
  DATE_FILTER_PRESETS,
  findDateFilterPreset,
} from '../utils/date-filter-presets';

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
  today,
}: {
  filters: BankTransactionFilterParams;
  today: string;
}) {
  const isMobile = useIsMobile();
  const navigate = useNavigate({from: '/transactions/'});
  const todayDate = parseISO(today);
  const {from, to} = filters.date ?? {};
  const [month, setMonth] = useState(() => parseISO(from ?? today));
  const [customChosen, setCustomChosen] = useState(
    () => Boolean(from ?? to) && !findDateFilterPreset(filters.date, today),
  );
  const calendarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (customChosen) calendarRef.current?.scrollIntoView({block: 'nearest'});
  }, [customChosen]);

  const pick = (date: BankTransactionFilterParams['date']) =>
    void navigate({search: (prev) => ({...prev, date})});

  const preset = customChosen ? undefined : findDateFilterPreset(filters.date, today);
  const isCustom = customChosen || (!preset && Boolean(from ?? to));
  const options: PickOneOption[] = [
    ...DATE_FILTER_PRESETS.map(({label, getRange}) => ({
      key: label,
      label,
      isChosen: label === preset?.label,
      onChoose: () => {
        const range = getRange(today);
        setCustomChosen(false);
        setMonth(parseISO(range.from));
        pick(range);
      },
    })),
    {key: 'custom', label: 'Custom', isChosen: isCustom, onChoose: () => setCustomChosen(true)},
  ];

  return (
    <FilterPaneScroll>
      <PickOneList label='Date range' options={options} />
      {isCustom && (
        <div
          ref={calendarRef}
          className='mt-2 overflow-hidden'
          data-testid='bank-transaction-mobile-calendar'
        >
          <Calendar
            className='w-full'
            fill
            mode='range'
            captionLayout='dropdown-buttons'
            weekStartsOn={1}
            fromDate={startOfYear(subYears(todayDate, DATE_FILTER_HISTORY_YEARS))}
            toDate={todayDate}
            today={todayDate}
            month={month}
            onMonthChange={setMonth}
            selected={
              filters.date && {
                from: from ? parseISO(from) : undefined,
                to: to ? parseISO(to) : undefined,
              }
            }
            onSelect={(range) =>
              pick(
                range?.from && {from: localDate(range.from), to: range.to && localDate(range.to)},
              )
            }
            disabled={{after: todayDate}}
            components={isMobile ? undefined : {Dropdown: CalendarSelect}}
          />
        </div>
      )}
    </FilterPaneScroll>
  );
}
