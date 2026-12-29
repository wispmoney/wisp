import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@base-ui/react/radio-group';
import {type ReactNode, type Ref, useId} from 'react';

import {cn} from '@/utils/cn';

import {CHOICE, ChoiceLabel, ChosenCheck} from './choice';
import {FieldFrame} from './field';
import type {FailureInPlace} from './gives-way';

export type ChoiceRow<Value extends string> = {
  value: Value;
  title: string;
  detail?: ReactNode;
  mark?: ReactNode;
};

type ChoiceRowsProps<Value extends string> = {
  rows: readonly ChoiceRow<Value>[];
  label: string;
  value: Value | null;
  onValueChange: (value: Value) => void;
  busy?: boolean;
  locked?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLElement>;
} & ({failure: FailureInPlace; hint?: ReactNode} | {failure?: undefined; hint?: undefined});

export function ChoiceRows<Value extends string>({
  rows,
  label,
  value,
  onValueChange,
  busy = false,
  locked = false,
  disabled = false,
  failure,
  hint,
  ref,
}: ChoiceRowsProps<Value>) {
  const id = useId();
  const labelId = `${id}-label`;
  const lineId = `${id}-line`;
  const failed = failure?.text !== undefined;
  const start = Math.max(
    0,
    rows.findIndex((row) => row.value === value),
  );
  const group = (
    <RadioGroup
      value={value}
      onValueChange={(next: Value | null) => next !== null && onValueChange(next)}
      readOnly={busy || locked}
      disabled={disabled}
      aria-label={failure ? undefined : label}
      aria-labelledby={failure ? labelId : undefined}
      aria-invalid={failed || undefined}
      aria-describedby={failed || hint !== undefined ? lineId : undefined}
      className='flex flex-col'
    >
      {rows.map((row, index) => (
        <RowChoice
          key={row.value}
          ref={index === start ? ref : undefined}
          {...row}
          checked={row.value === value}
          busy={busy}
          locked={locked}
        />
      ))}
    </RadioGroup>
  );
  if (!failure) return group;
  return (
    <FieldFrame
      label={label}
      hint={hint}
      failure={failure}
      lineId={lineId}
      name={(text) => (
        <span id={labelId} className='font-display text-heading text-balance text-ink'>
          {text}
        </span>
      )}
    >
      {group}
    </FieldFrame>
  );
}

function RowChoice<Value extends string>({
  value,
  title,
  detail,
  mark,
  checked,
  busy,
  locked,
  ref,
}: ChoiceRow<Value> & {
  checked: boolean;
  busy: boolean;
  locked: boolean;
  ref?: Ref<HTMLElement>;
}) {
  const titleId = useId();
  const detailId = useId();
  return (
    <Radio.Root
      ref={ref}
      value={value}
      nativeButton
      render={<button type='button' />}
      aria-labelledby={titleId}
      aria-describedby={detail ? detailId : undefined}
      aria-disabled={busy || locked || undefined}
      className={cn(CHOICE, detail && 'min-h-choice-lines', busy && 'opacity-50')}
    >
      <ChoiceLabel mark={mark} checked={checked}>
        <span id={titleId} className='block'>
          {title}
        </span>
        {detail && (
          <span id={detailId} className='block text-detail text-balance text-ink-quiet'>
            {detail}
          </span>
        )}
      </ChoiceLabel>
      <ChosenCheck shown={checked} />
    </Radio.Root>
  );
}
