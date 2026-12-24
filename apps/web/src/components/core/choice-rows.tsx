import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@base-ui/react/radio-group';
import {Check} from 'lucide-react';
import {type ReactNode, useId} from 'react';

import {cn} from '@/utils/cn';

import {CHOICE} from './choice';

export type ChoiceRow<Value extends string> = {
  value: Value;
  title: string;
  detail?: ReactNode;
  mark?: ReactNode;
};

type ChoiceRowsProps<Value extends string> = {
  rows: readonly ChoiceRow<Value>[];
  value: Value | null;
  onValueChange: (value: Value) => void;
  busy?: boolean;
  disabled?: boolean;
  'data-sample'?: string;
} & ({label: string; labelledBy?: undefined} | {labelledBy: string; label?: undefined});

export function ChoiceRows<Value extends string>({
  rows,
  value,
  onValueChange,
  busy = false,
  disabled = false,
  label,
  labelledBy,
  ...data
}: ChoiceRowsProps<Value>) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next: Value | null) => next !== null && onValueChange(next)}
      readOnly={busy}
      disabled={disabled}
      aria-label={label}
      aria-labelledby={labelledBy}
      className='flex flex-col'
      {...data}
    >
      {rows.map((row) => (
        <RowChoice key={row.value} {...row} checked={row.value === value} busy={busy} />
      ))}
    </RadioGroup>
  );
}

function RowChoice<Value extends string>({
  value,
  title,
  detail,
  mark,
  checked,
  busy,
}: ChoiceRow<Value> & {checked: boolean; busy: boolean}) {
  const titleId = useId();
  const detailId = useId();
  return (
    <Radio.Root
      value={value}
      nativeButton
      render={<button type='button' />}
      aria-labelledby={titleId}
      aria-describedby={detail ? detailId : undefined}
      aria-disabled={busy || undefined}
      className={cn(CHOICE, detail && 'min-h-choice-lines', busy && 'cursor-default')}
    >
      {mark}
      <span className='min-w-0 flex-1 wrap-anywhere'>
        <span id={titleId} className={cn('block', checked && 'text-action')}>
          {title}
        </span>
        {detail && (
          <span id={detailId} className='block text-detail text-pretty text-ink-quiet'>
            {detail}
          </span>
        )}
      </span>
      <Check
        aria-hidden
        className={cn(
          'ml-auto size-check shrink-0 icon-stroke text-action',
          !checked && 'invisible',
        )}
      />
    </Radio.Root>
  );
}
