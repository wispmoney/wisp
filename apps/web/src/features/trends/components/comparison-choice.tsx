import type {SpendingComparison} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Menu, MenuRadioGroup, MenuRadioItem} from '@/components/core/menu';
import {
  type ShownPeriod,
  comparisonLabel,
  comparisonsOf,
} from '@/features/banking/utils/shown-period';

const LOOK = {variant: 'text', trailingIcon: <ChevronDown aria-hidden />} as const;

export function ComparisonRoom({name}: {name: string}) {
  return (
    <Button {...LOOK} disabled>
      {name}
    </Button>
  );
}

export function ComparisonChoice({
  period,
  value,
  name,
  onChange,
}: {
  period: ShownPeriod;
  value: SpendingComparison;
  name: string;
  onChange: (value: SpendingComparison) => void;
}) {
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
        {comparisonsOf(period).map((one) => (
          <MenuRadioItem key={one} value={one}>
            {comparisonLabel(period, one)}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}
