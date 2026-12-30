import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@base-ui/react/radio-group';
import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export type PictureOption<Value extends string> = {
  value: Value;
  label: string;
  picture: ReactNode;
};

type PictureChoiceProps<Value extends string> = {
  label: string;
  options: readonly PictureOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
};

export function PictureChoice<Value extends string>({
  label,
  options,
  value,
  onValueChange,
}: PictureChoiceProps<Value>) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next: Value) => onValueChange(next)}
      aria-label={label}
      className='grid auto-cols-fr grid-flow-col gap-3 wide:max-w-120'
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          nativeButton
          render={<button type='button' />}
          className='group/picture flex min-w-0 press flex-col rounded-row font-text text-copy text-ink-soft focus-ring focus-outside data-checked:text-action'
        >
          <span
            aria-hidden
            data-picture
            className={cn(
              'relative block w-full overflow-hidden rounded-row outline-1 -outline-offset-1 outline-rule',
              'group-hover/picture:outline-ink-quiet group-data-checked/picture:outline-2 group-data-checked/picture:outline-action',
            )}
          >
            {option.picture}
            <span className='absolute right-1.5 bottom-1.5 grid size-check place-items-center rounded-full bg-action text-on-action not-group-data-checked/picture:hidden forced-colors:border forced-colors:border-forced-edge'>
              <Check className='size-check-glyph icon-stroke' />
            </span>
          </span>
          <span className='w-full py-2 text-center wrap-anywhere'>{option.label}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
