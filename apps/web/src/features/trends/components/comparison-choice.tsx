import type {SpendingComparison} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';

const LOOK = {variant: 'text', bleeds: 'words', trailingIcon: <ChevronDown aria-hidden />} as const;

export function ComparisonRoom({name}: {name: string}) {
  return (
    <Button {...LOOK} disabled>
      {name}
    </Button>
  );
}

type ComparisonChoiceProps = {
  options: readonly {value: SpendingComparison; label: string}[];
  value: SpendingComparison;
  name: string;
  onChange: (value: SpendingComparison) => void;
};

export function ComparisonChoice({options, value, name, onChange}: ComparisonChoiceProps) {
  return (
    <Menu
      title='Compare with'
      trigger={
        <Button {...LOOK} aria-label={`Compared with ${name}. Change`}>
          {name}
        </Button>
      }
    >
      <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as SpendingComparison)}>
        {options.map((option) => (
          <MenuRadioItem key={option.value} value={option.value}>
            {option.label}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}
