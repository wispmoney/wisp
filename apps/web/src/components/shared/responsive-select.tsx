import {type ComponentProps, Fragment, useRef, useState} from 'react';

import {PickOneList} from '@/components/shared/pick-one-list';
import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {FIELD_AS_TEXT, PickerSaving, PickerTrigger} from '@/components/shared/picker-trigger';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';
import {focusChosen} from '@/utils/focus-chosen';
import {selectionHaptic} from '@/utils/haptics';

type ResponsiveSelectProps = Omit<
  ComponentProps<typeof SelectTrigger>,
  'value' | 'onChange' | 'children'
> & {
  title: string;
  description: string;
  value: string;
  shown?: string;
  saving?: boolean;
  variant?: 'outline' | 'text';
  options: readonly {value: string; label: string; startsGroup?: boolean}[];
  onValueChange: (value: string) => void;
};

export function ResponsiveSelect({
  title,
  description,
  value,
  shown,
  saving = false,
  variant = 'outline',
  options,
  onValueChange,
  disabled,
  className,
  ...field
}: ResponsiveSelectProps) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const pointerType = useRef('');
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));

  if (!isMobile)
    return (
      <Select
        open={open}
        onOpenChange={setOpen}
        disabled={disabled || saving}
        value={value}
        onValueChange={onValueChange}
      >
        <SelectTrigger className={cn(variant === 'text' && FIELD_AS_TEXT, className)} {...field}>
          {saving ? (
            <PickerSaving />
          ) : (
            // Radix: Select shows the placeholder, not the children, for a value in no option.
            <SelectValue placeholder={shown}>{shown}</SelectValue>
          )}
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <Fragment key={option.value}>
              {option.startsGroup && <SelectSeparator />}
              <SelectItem value={option.value}>{option.label}</SelectItem>
            </Fragment>
          ))}
        </SelectContent>
      </Select>
    );

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <PickerTrigger
          {...field}
          aria-expanded={open}
          busy={disabled || saving}
          variant={variant}
          className={className}
        >
          {saving ? (
            <PickerSaving />
          ) : (
            <span className='min-w-0 truncate'>
              {shown ?? options.find((option) => option.value === value)?.label}
            </span>
          )}
        </PickerTrigger>
      </DrawerTrigger>
      <PickerSheetContent
        ref={escapeRef}
        onEscapeKeyDown={escapeToTopmost}
        title={title}
        description={description}
        onOpenAutoFocus={focusChosen}
      >
        <div
          className='min-h-0 overflow-y-auto overscroll-contain p-2'
          onPointerDownCapture={(event) => {
            pointerType.current = event.pointerType;
          }}
          onKeyDownCapture={() => {
            pointerType.current = '';
          }}
        >
          <PickOneList
            label={title}
            options={options.map((option) => ({
              key: option.value,
              label: option.label,
              isChosen: option.value === value,
              onChoose: () => {
                setOpen(false);
                if (option.value === value) return;
                selectionHaptic(pointerType.current);
                onValueChange(option.value);
              },
            }))}
          />
        </div>
      </PickerSheetContent>
    </Drawer>
  );
}
