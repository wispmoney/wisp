import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@base-ui/react/radio-group';
import {Check} from 'lucide-react';
import {type CSSProperties, useId} from 'react';

export type ColorOption<Value extends string> = {
  value: Value;
  label: string;
  color: `var(--color-${string})`;
};

type ColorChoiceProps<Value extends string> = {
  label: string;
  options: readonly ColorOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  busy?: boolean;
};

export function ColorChoice<Value extends string>({
  label,
  options,
  value,
  onValueChange,
  busy = false,
}: ColorChoiceProps<Value>) {
  const labelId = useId();
  return (
    <div className='font-text'>
      <p id={labelId} className='pb-1.5 text-field-label text-ink-quiet'>
        {label}
      </p>
      <RadioGroup
        value={value}
        onValueChange={(next: Value) => onValueChange(next)}
        aria-labelledby={labelId}
        readOnly={busy}
        aria-disabled={busy || undefined}
        className='grid grid-cols-4 aria-disabled:opacity-50 wide:-mx-2 wide:flex'
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            aria-label={option.label}
            nativeButton
            render={<button type='button' />}
            style={{'--tone': option.color} as CSSProperties}
            className='group/color grid min-h-touch min-w-0 press place-items-center rounded-focus focus-ring focus-inside wide:min-w-touch'
          >
            <span
              data-swatch
              className='grid size-swatch place-items-center rounded-full bg-(--tone) text-on-tag ring-offset-2 ring-offset-paper group-hover/color:ring-1 group-hover/color:ring-ink-quiet group-data-checked/color:ring-2 group-data-checked/color:ring-action forced-colors:forced-color-adjust-none'
            >
              <Check
                aria-hidden
                className='size-check-glyph icon-stroke not-group-data-checked/color:hidden'
              />
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
