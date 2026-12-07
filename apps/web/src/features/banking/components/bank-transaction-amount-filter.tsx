import {useEffect, useEffectEvent, useId, useState} from 'react';

import {FilterPaneScroll} from '@/components/shared/filter-menu';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useAmountFilter} from '@/hooks/use-amount-filter';

import {type BankTransactionFilterParams, isAmountBound} from '../types/bank-transaction';
import {AMOUNT_FILTER_PRESETS, type AmountRange, formatAmountBound} from '../utils/amount-filter';

const BOUNDS = [
  {side: 'min', label: 'At least'},
  {side: 'max', label: 'At most'},
] as const;

const TYPING_PAUSE_MS = 300;

const toText = ({min, max}: AmountRange) => ({
  min: min === undefined ? '' : String(min),
  max: max === undefined ? '' : String(max),
});

/** What a field holds as an amount: nothing typed is no bound, anything that is no amount is `null`. */
function toBound(text: string) {
  const typed = text.trim().replace(',', '.');
  if (!typed) return undefined;
  return isAmountBound(typed) ? Number(typed) : null;
}

function readFields(text: {min: string; max: string}): AmountRange | string {
  const min = toBound(text.min);
  const max = toBound(text.max);
  if (min === null || max === null) return 'Enter an amount, such as 25 or 25.50.';
  if (min !== undefined && max !== undefined && min > max)
    return 'The lowest amount is above the highest.';
  return {min, max};
}

const sameRange = (a: AmountRange, b: AmountRange) => a.min === b.min && a.max === b.max;

export function BankTransactionAmountFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {range, preset: activePreset, apply} = useAmountFilter(filters);
  const currency = useReportingCurrency().data?.currency;
  const messageId = useId();
  const [text, setText] = useState(() => toText(range));
  const [typing, setTyping] = useState(false);
  // A range set elsewhere (a quick range, Reset, a chip removed) replaces what the fields hold. While one has focus
  // the range coming back is the one typed a moment ago, and what was typed since stays.
  const [shownRange, setShownRange] = useState(range);
  if (!sameRange(range, shownRange)) {
    setShownRange(range);
    if (!typing) setText(toText(range));
  }

  const typed = readFields(text);
  const message = typeof typed === 'string' ? typed : null;
  const applyTyped = useEffectEvent(() => {
    if (typeof typed !== 'string' && !sameRange(typed, range)) apply(typed);
  });
  useEffect(() => {
    const timeoutId = window.setTimeout(applyTyped, TYPING_PAUSE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [text]);
  // The panel closing inside the pause still applies what was typed.
  useEffect(() => () => applyTyped(), []);

  const money = (value: number) => formatAmountBound(value, currency);

  return (
    <FilterPaneScroll>
      <div className='grid gap-3 p-1'>
        <ToggleGroup
          type='single'
          variant='segment'
          size='segmentFit'
          aria-label='Quick ranges'
          value={activePreset?.id ?? ''}
          // Choosing the range already in force again keeps it.
          onValueChange={(id) => {
            const preset = AMOUNT_FILTER_PRESETS.find((candidate) => candidate.id === id);
            if (!preset) return;
            // The fields take the range at once, so a bound typed a moment ago is not applied over it.
            setText(toText(preset.range));
            apply(preset.range);
          }}
          className='grid grid-cols-3 gap-1'
        >
          {AMOUNT_FILTER_PRESETS.map((preset) => (
            <ToggleGroupItem key={preset.id} value={preset.id}>
              {preset.label(money)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div
          className='grid grid-cols-2 gap-2'
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
        >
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
            : 'Amounts in your main currency, in or out.'}
        </p>
        {message && (
          <FieldError id={messageId} role='alert'>
            {message}
          </FieldError>
        )}
      </div>
    </FilterPaneScroll>
  );
}
