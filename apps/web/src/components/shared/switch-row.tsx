import {type ReactNode, useId} from 'react';

import {PROPERTY_VALUE_HEIGHT} from '@/components/shared/property-list';
import {Skeleton} from '@/components/ui/skeleton';
import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

type SwitchRowProps = {
  label: ReactNode;
  /** Before the label, such as a bank's logo. The label and status then keep to one line each, so rows match in height. */
  mark?: ReactNode;
  /** One line under the label saying what the switch's state means; announced when it changes. */
  status?: ReactNode;
  /** A way out after the status, on its line where both fit, such as handing the choice back. */
  action?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Its state is still loading: a bone holds the switch's place, beside whatever of the row is already known. */
  loading?: boolean;
  /** In a properties panel, which pads its rows itself: no side padding, its rows' height, a hairline under the row. */
  flush?: boolean;
  'data-testid'?: string;
  switchTestId?: string;
};

/** A setting as a row: its label, a status line and a switch. The label covers the row, so a tap anywhere flips it. */
export function SwitchRow({
  label,
  mark,
  status,
  action,
  checked,
  disabled,
  onCheckedChange,
  loading = false,
  flush = false,
  'data-testid': testId,
  switchTestId,
}: SwitchRowProps) {
  const id = useId();
  const statusId = `${id}-status`;
  return (
    <div
      data-testid={testId}
      className={cn(
        'relative flex touch-manipulation items-center justify-between transition-colors',
        mark ? 'gap-3' : 'gap-4',
        flush ? 'border-b border-border/60 py-1.5' : 'min-h-16 px-4 py-3',
        // First in a panel, a label with a status line under it sits level with a first row's label.
        flush && status && 'first:pt-3',
        !flush && !disabled && 'hover:wash-hover',
      )}
    >
      {mark}
      <div
        className={cn(
          'min-w-0',
          mark && 'flex-1 grid-cols-[minmax(0,1fr)]',
          flush && cn('grid content-center', PROPERTY_VALUE_HEIGHT),
        )}
      >
        <label
          htmlFor={id}
          title={mark && typeof label === 'string' ? label : undefined}
          className={cn(
            mark && 'truncate',
            'block text-body font-medium after:absolute after:inset-0',
            !disabled && !loading && 'cursor-pointer',
          )}
        >
          {label}
        </label>
        {(status || action) && (
          // The action's own padding is the gap after the status, and lines its text up with the label once wrapped.
          <div className={cn('mt-0.5 -ml-2 flex items-baseline', !mark && 'flex-wrap')}>
            {status && (
              <span
                id={statusId}
                aria-live='polite'
                className={cn(
                  'ml-2 block min-w-0 text-body-small text-muted-foreground',
                  mark ? 'truncate' : 'wrap-break-word',
                )}
              >
                {status}
              </span>
            )}
            {action && <span className='relative z-10 block w-fit'>{action}</span>}
          </div>
        )}
      </div>
      {loading ? (
        <Skeleton aria-hidden='true' className='h-5 w-9 shrink-0 rounded-full' />
      ) : (
        <Switch
          id={id}
          className='relative z-10'
          checked={checked}
          disabled={disabled}
          aria-describedby={status ? statusId : undefined}
          onCheckedChange={onCheckedChange}
          data-testid={switchTestId}
        />
      )}
    </div>
  );
}
