import type {SpendingComparison} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';
import {useState} from 'react';

import {PickOneList} from '@/components/shared/pick-one-list';
import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {Button} from '@/components/ui/button';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {focusChosen} from '@/utils/focus-chosen';

import {type SpendingPeriod, comparisonName, comparisonOptions} from '../utils/spending-period';

export function ComparisonMenu({
  period,
  value,
  onChange,
}: {
  period: SpendingPeriod;
  value: SpendingComparison;
  onChange: (comparison: SpendingComparison) => void;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const options = comparisonOptions(period);
  const trigger = (
    <Button
      variant='ghost'
      size='inline'
      aria-label={`Compared with ${comparisonName(period, value)}. Change`}
    >
      {comparisonName(period, value)}
      <ChevronDown aria-hidden='true' className='text-muted-foreground' />
    </Button>
  );
  if (isMobile)
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <PickerSheetContent
          title='Compare with'
          description='What the figures are compared with'
          onOpenAutoFocus={focusChosen}
        >
          <div className='min-h-0 overflow-y-auto overscroll-contain p-2'>
            <PickOneList
              label='Compare with'
              options={options.map((option) => ({
                key: option.value,
                label: option.label,
                isChosen: option.value === value,
                onChoose: () => {
                  setOpen(false);
                  onChange(option.value);
                },
              }))}
            />
          </div>
        </PickerSheetContent>
      </Drawer>
    );
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align='start'>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as SpendingComparison)}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
