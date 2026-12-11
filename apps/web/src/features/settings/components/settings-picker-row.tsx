import {type ReactNode, useState} from 'react';

import {PickerTrigger} from '@/components/shared/picker-trigger';
import {PropertyRow} from '@/components/shared/property-list';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {PickerSheetContent} from '@/features/banking/components/picker-sheet-content';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';

/**
 * A setting picked from a list: the field in its row opens the list as a dropdown on desktop and a sheet on phones.
 * While a choice saves, the field says so and stays shut, so a second choice can't race the first.
 */
export function SettingsPickerRow({
  id,
  label,
  value,
  saving,
  description,
  'data-testid': testId,
  children,
}: {
  /** A search result that names the row scrolls to it. */
  id: string;
  label: string;
  value: ReactNode;
  saving: boolean;
  /** What the choice changes, under the list. */
  description: string;
  'data-testid'?: string;
  /** The list; a pick calls `close` first. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));
  const fieldId = `${id}-field`;
  const close = () => setOpen(false);

  const trigger = (
    <PickerTrigger
      id={fieldId}
      aria-expanded={open}
      busy={saving}
      data-testid={testId}
      className='w-full max-sm:h-11 pointer-coarse:h-11'
    >
      <span className='min-w-0 truncate'>{value}</span>
    </PickerTrigger>
  );
  const body = (
    <div className='flex min-h-0 flex-1 flex-col gap-2 p-3'>
      {children(close)}
      <p className='text-body-small text-muted-foreground'>{description}</p>
    </div>
  );

  return (
    <PropertyRow
      id={id}
      label={label}
      htmlFor={fieldId}
      status={
        <span role='status' aria-live='polite' className='block text-label'>
          {saving ? 'Saving…' : ''}
        </span>
      }
    >
      {isMobile ? (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerTrigger asChild>{trigger}</DrawerTrigger>
          <PickerSheetContent
            ref={escapeRef}
            onEscapeKeyDown={escapeToTopmost}
            title={label}
            description={description}
            // Phones keep the keyboard down until the search is tapped.
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <div className='flex h-[78dvh] min-h-0 flex-col'>{body}</div>
          </PickerSheetContent>
        </Drawer>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            ref={escapeRef}
            onEscapeKeyDown={escapeToTopmost}
            align='start'
            aria-label={label}
            // The list opens with nothing focused, so the search doesn't light up; Tab reaches it.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            className='flex h-96 w-(--radix-popover-trigger-width) min-w-80 flex-col p-0'
          >
            {body}
          </PopoverContent>
        </Popover>
      )}
    </PropertyRow>
  );
}
