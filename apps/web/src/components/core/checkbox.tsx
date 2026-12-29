import {Checkbox as BaseCheckbox} from '@base-ui/react/checkbox';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {CHOICE, ChoiceLabel, Tick} from './choice';

type CheckboxProps = {[data: `data-${string}`]: string | undefined} & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  mark?: ReactNode;
  disabled?: boolean;
  busy?: boolean;
  tickBeside?: 'all' | 'first-line';
  children: ReactNode;
};

export function Checkbox({
  checked,
  onCheckedChange,
  mark,
  disabled,
  busy = false,
  tickBeside = 'all',
  children,
  ...props
}: CheckboxProps) {
  return (
    <BaseCheckbox.Root
      checked={checked}
      onCheckedChange={(next: boolean) => !busy && onCheckedChange(next)}
      aria-disabled={busy || undefined}
      disabled={disabled}
      nativeButton
      render={<button type='button' />}
      className={cn(CHOICE, busy && 'opacity-50')}
      {...props}
    >
      <ChoiceLabel mark={mark} checked={checked}>
        {children}
      </ChoiceLabel>
      <span
        className={cn(
          'ml-auto flex shrink-0 items-center',
          tickBeside === 'first-line' && 'h-lh self-start',
        )}
      >
        <Tick checked={checked} />
      </span>
    </BaseCheckbox.Root>
  );
}
