import type {CashFlowInterval} from '@wisp/contracts';

import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';

const INTERVALS: {value: CashFlowInterval; label: string}[] = [
  {value: 'week', label: 'Week'},
  {value: 'month', label: 'Month'},
  {value: 'year', label: 'Year'},
];

export function IntervalToggle({
  value,
  onChange,
  label,
}: {
  value: CashFlowInterval;
  onChange: (value: CashFlowInterval) => void;
  label: string;
}) {
  return (
    <ToggleGroup
      type='single'
      variant='segment'
      size='segment'
      value={value}
      onValueChange={(next) => {
        const item = INTERVALS.find((interval) => interval.value === next);
        if (item) onChange(item.value);
      }}
      aria-label={label}
    >
      {INTERVALS.map((item) => (
        <ToggleGroupItem key={item.value} value={item.value}>
          {item.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
