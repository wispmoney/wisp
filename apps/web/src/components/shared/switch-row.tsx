import {type ReactNode, useId} from 'react';

import {PROPERTY_VALUE_HEIGHT} from '@/components/shared/property-list';
import {Skeleton} from '@/components/ui/skeleton';
import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

type SwitchRowProps = {
  label: ReactNode;
  mark?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  loading?: boolean;
  flush?: boolean;
  'data-testid'?: string;
  switchTestId?: string;
};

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
          className={cn(
            mark && 'wrap-anywhere',
            'block text-body font-medium after:absolute after:inset-0',
            !disabled && !loading && 'cursor-pointer',
          )}
        >
          {label}
        </label>
        {(status || action) && (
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
