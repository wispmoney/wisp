import {useEffect, useEffectEvent, useId, useState} from 'react';

import {FilterPaneScroll} from '@/components/shared/filter-menu';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useReportingCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import {useBankTransactionAmountFilter} from '@/hooks/use-bank-transaction-amount-filter';
import {useDebouncedValue} from '@/hooks/use-debounced-value';

import {type BankTransactionFilterParams, isAmountBound} from '../types/bank-transaction';
import {AMOUNT_FILTER_PRESETS, type AmountRange, formatAmountBound} from '../utils/amount-filter';

const BOUNDS = [
  {side: 'min', label: 'At least'},
  {side: 'max', label: 'At most'},
] as const;

const toText = ({min, max}: AmountRange) => ({
  min: min === undefined ? '' : String(min),
  max: max === undefined ? '' : String(max),
});

/**
 * What a field holds as an amount: nothing typed is no bound, anything that is no amount is `null`. A decimal point
 * may lead or end the number, as it does on the way to one: ".5" is 0.5 and "25." is 25.
 */
function toBound(text: string) {
  const typed = text.trim().replace(',', '.');
  if (!typed) return undefined;
  const number = typed.replace(/^\.(\d)/, '0.$1').replace(/^(\d+)\.$/, '$1');
  return isAmountBound(number) ? Number(number) : null;
}

/** Whether more typing can still make an amount of it, as "." can and "1.234" or a letter cannot. */
const canBecomeBound = (text: string) =>
  toBound(text) !== null || isAmountBound(`0${text.trim().replace(',', '.')}0`);

type Fields = {min: string; max: string};
type Read = {range: AmountRange} | {error: string; halfTyped: boolean};

function readFields(text: Fields): Read {
  const min = toBound(text.min);
  const max = toBound(text.max);
  if (min === null || max === null)
    return {
      error: 'Enter an amount, such as 25 or 25.50.',
      halfTyped: canBecomeBound(text.min) && canBecomeBound(text.max),
    };
  // The higher bound is often below the lower one on the way to its last digit.
  if (min !== undefined && max !== undefined && min > max)
    return {error: 'The lowest amount is above the highest.', halfTyped: true};
  return {range: {min, max}};
}

const sameRange = (a: AmountRange, b: AmountRange) => a.min === b.min && a.max === b.max;

export function BankTransactionAmountFilter({filters}: {filters: BankTransactionFilterParams}) {
  const {range, preset: activePreset, apply} = useBankTransactionAmountFilter(filters);
  const currency = useReportingCurrency().data?.currency;
  const fieldId = useId();
  const messageId = `${fieldId}-message`;
  const [text, setText] = useState(() => toText(range));
  const settledText = useDebouncedValue(text);
  const unsettled = text !== settledText;
  const [typing, setTyping] = useState(false);
  const typed = readFields(text);
  // A range set elsewhere (a quick range, Reset, a chip removed, Back) replaces what the fields hold. A field with
  // focus keeps its text when the range is the one it reads ("25." for 25), and what was typed since the last pause.
  const [shownRange, setShownRange] = useState(range);
  if (!sameRange(range, shownRange)) {
    setShownRange(range);
    const readsRange = 'range' in typed && sameRange(typed.range, range);
    if (!typing || (!unsettled && !readsRange)) setText(toText(range));
  }

  const applyText = useEffectEvent((fields: Fields) => {
    const read = readFields(fields);
    if ('range' in read && !sameRange(read.range, range)) apply(read.range);
  });
  useEffect(() => applyText(settledText), [settledText]);
  // The panel closing inside the pause still applies what was typed.
  const applyTyped = useEffectEvent(() => applyText(text));
  useEffect(() => () => applyTyped(), []);

  // A number on its way to an amount is no error until typing pauses on it or the field is left.
  const waiting = 'error' in typed && typed.halfTyped && typing && unsettled;
  const message = 'error' in typed && !waiting ? typed.error : null;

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
            <div key={side} className='grid gap-1'>
              <Label variant='field' htmlFor={`${fieldId}-${side}`}>
                {label}
              </Label>
              <Input
                id={`${fieldId}-${side}`}
                inputMode='decimal'
                autoComplete='off'
                value={text[side]}
                onChange={(event) => setText({...text, [side]: event.target.value})}
                aria-invalid={message !== null || undefined}
                aria-describedby={message === null ? undefined : messageId}
              />
            </div>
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
