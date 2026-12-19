import {Checkbox as BaseCheckbox} from '@base-ui/react/checkbox';
import type {ReactNode} from 'react';

import {CHOICE, ChoiceLabel, Tick} from './choice';

type CheckboxProps = {[data: `data-${string}`]: string | undefined} & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  mark?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
};

export function Checkbox({
  checked,
  onCheckedChange,
  mark,
  disabled,
  children,
  ...props
}: CheckboxProps) {
  return (
    <BaseCheckbox.Root
      checked={checked}
      onCheckedChange={(next: boolean) => onCheckedChange(next)}
      disabled={disabled}
      nativeButton
      render={<button type='button' />}
      className={CHOICE}
      {...props}
    >
      <ChoiceLabel mark={mark} checked={checked}>
        {children}
      </ChoiceLabel>
      <Tick checked={checked} />
    </BaseCheckbox.Root>
  );
}
