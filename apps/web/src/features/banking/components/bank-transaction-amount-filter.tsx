import {useNavigate} from '@tanstack/react-router';
import {useEffect, useEffectEvent, useId, useState} from 'react';

import {FilterPaneScroll} from '@/components/shared/filter-menu';
import {Input} from '@/components/ui/input';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useDebouncedValue} from '@/hooks/use-debounced-value';

import {
  BANK_TRANSACTION_AMOUNT_FILTER_MAX,
  type BankTransactionFilterParams,
} from '../types/bank-transaction';
import {
  AMOUNT_FILTER_PRESETS,
  type AmountRange,
  amountPresetOf,
  formatAmountBound,
} from '../utils/amount-filter';

const BOUNDS = [
  {side: 'min', label: 'At least'},
  {side: 'max', label: 'At most'},
] as const;

const toText = (value: number | undefined) => (value === undefined ? '' : String(value));

/** What a field holds as an amount: nothing typed is no bound, anything that is no amount is `null`. */
function toBound(text: string) {
  const typed = text.trim().replace(',', '.');
  if (!typed) return undefined;
  const value = Number(typed);
  return /^\d+(\.\d{1,2})?$/.test(typed) && value <= BANK_TRANSACTION_AMOUNT_FILTER_MAX
    ? value
    : null;
}

const sameRange = (a: AmountRange, b: AmountRange) => a.min === b.min && a.max === b.max;

/**
 * The size of the amount in the reporting currency, whichever way the money went: quick ranges, or a lowest and a
 * highest amount, which apply after a pause in typing once both read as amounts in order.
 */
export function BankTransactionAmountFilter({filters}: {filters: BankTransactionFilterParams}) {
  const navigate = useNavigate({from: '/transactions/'});
  const currency = useReportingCurrency().data?.currency;
  const messageId = useId();
  const range = filters.amount ?? {};
  const [text, setText] = useState({min: toText(range.min), max: toText(range.max)});
  // A range set elsewhere (a quick range, Reset, a chip removed, Back) replaces what is typed.
  const [shownRange, setShownRange] = useState(range);
  if (!sameRange(range, shownRange)) {
    setShownRange(range);
    setText({min: toText(range.min), max: toText(range.max)});
  }

  const apply = (next: AmountRange) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        amount: next.min === undefined && next.max === undefined ? undefined : next,
      }),
    });

  const min = toBound(text.min);
  const max = toBound(text.max);
  const problem = () => {
    if (min === null || max === null) return 'Enter an amount, such as 25 or 25.50.';
    if (min !== undefined && max !== undefined && min > max)
      return 'The lowest amount is above the highest.';
    return null;
  };
  const message = problem();
  const settledText = useDebouncedValue(text);
  const applyTyped = useEffectEvent((typed: typeof text) => {
    const next = {min: toBound(typed.min), max: toBound(typed.max)};
    if (next.min === null || next.max === null) return;
    if (next.min !== undefined && next.max !== undefined && next.min > next.max) return;
    if (!sameRange(next as AmountRange, range)) apply(next as AmountRange);
  });
  useEffect(() => applyTyped(settledText), [settledText]);

  const money = (value: number) => formatAmountBound(value, currency);

  return (
    <FilterPaneScroll>
      <div className='grid gap-3 p-1'>
        <ToggleGroup
          type='single'
          variant='segment'
          size='segment'
          aria-label='Quick ranges'
          value={amountPresetOf(range)?.id ?? ''}
          // Choosing the range already in force again keeps it.
          onValueChange={(id) => {
            const preset = AMOUNT_FILTER_PRESETS.find((candidate) => candidate.id === id);
            if (preset) apply(preset.range);
          }}
          className='grid grid-cols-3 gap-1'
        >
          {AMOUNT_FILTER_PRESETS.map((preset) => (
            <ToggleGroupItem key={preset.id} value={preset.id} className='px-1 whitespace-nowrap'>
              {preset.label(money)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className='grid grid-cols-2 gap-2'>
          {BOUNDS.map(({side, label}) => (
            <label key={side} className='grid gap-1 text-caption text-muted-foreground'>
              {label}
              <Input
                inputMode='decimal'
                autoComplete='off'
                value={text[side]}
                onChange={(event) => setText({...text, [side]: event.target.value})}
                aria-invalid={message !== null || undefined}
                aria-describedby={message === null ? undefined : messageId}
                className='text-foreground'
              />
            </label>
          ))}
        </div>
        <p className='text-caption text-muted-foreground'>
          {currency
            ? `Amounts in ${currency}, in or out.`
            : 'Amounts in your reporting currency, in or out.'}
        </p>
        {message && (
          <p id={messageId} role='alert' className='text-body font-medium text-destructive'>
            {message}
          </p>
        )}
      </div>
    </FilterPaneScroll>
  );
}
