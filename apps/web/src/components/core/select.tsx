import {ChevronDown} from 'lucide-react';

import {Button} from './button';
import {Menu, MenuRadioGroup, MenuRadioItem} from './menu';

type SelectProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: {value: string; label: string}[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function Select({label, value, onValueChange, options, open, onOpenChange}: SelectProps) {
  const current = options.find((option) => option.value === value)?.label ?? '';
  return (
    <Menu
      title={label}
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <Button variant='soft' aria-label={`${label}, ${current}`} trailingIcon={<ChevronDown />}>
          {current}
        </Button>
      }
    >
      <MenuRadioGroup value={value} onValueChange={onValueChange}>
        {options.map((option) => (
          <MenuRadioItem key={option.value} value={option.value}>
            {option.label}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}
