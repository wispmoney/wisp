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
import {selectionHaptic} from '@/utils/haptics';

type ResponsiveSelectProps = Omit<
  ComponentProps<typeof SelectTrigger>,
  'value' | 'onChange' | 'children'
> & {
  /** The sheet's title, the field's own label. */
  title: string;
  /** What is being chosen, read by assistive technology only. */
  description: string;
  value: string;
  /** What the field shows instead of the chosen option's label. */
  shown?: string;
  /** While a choice saves, the field reads "Saving…" and stays shut. */
  saving?: boolean;
  /** `text` reads as the action at the end of a group's heading line. */
  variant?: 'outline' | 'text';
  /** `startsGroup` draws the desktop list's line above the option. */
  options: readonly {value: string; label: string; startsGroup?: boolean}[];
  onValueChange: (value: string) => void;
};

/** A short pick-one list in a form: the app's select on desktop, a sheet on phones. Other props go to the field. */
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
      <Select disabled={disabled || saving} value={value} onValueChange={onValueChange}>
        <SelectTrigger className={cn(variant === 'text' && FIELD_AS_TEXT, className)} {...field}>
          {saving ? (
            <PickerSaving />
          ) : (
            // Radix shows the placeholder, not the children, for a value in no option.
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
        // Opens on the chosen option, scrolled to in a long list.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement)
            .querySelector<HTMLElement>('[aria-checked="true"]')
            ?.focus();
        }}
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
