import {type ReactNode, useId} from 'react';

import {PROPERTY_VALUE_HEIGHT} from '@/components/shared/property-list';
import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

type SwitchRowProps = {
  label: ReactNode;
  /** One line under the label saying what the switch's state means; announced when it changes. */
  status?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** In a properties panel, which pads its rows itself: no side padding, its rows' height, a hairline under the row. */
  flush?: boolean;
  'data-testid'?: string;
  switchTestId?: string;
};

/** A setting as a row: its label, a status line and a switch. The label covers the row, so a tap anywhere flips it. */
export function SwitchRow({
  label,
  status,
  checked,
  disabled,
  onCheckedChange,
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
        'relative flex touch-manipulation items-center justify-between gap-4 transition-colors',
        flush ? 'border-b border-border/60 py-1.5' : 'min-h-16 px-4 py-3',
        !flush && !disabled && 'hover:wash-hover',
      )}
    >
      <div className={cn('min-w-0', flush && cn('grid content-center', PROPERTY_VALUE_HEIGHT))}>
        <label
          htmlFor={id}
          className={cn(
            'block text-body font-medium after:absolute after:inset-0',
            !disabled && 'cursor-pointer',
          )}
        >
          {label}
        </label>
        {status && (
          <span
            id={statusId}
            aria-live='polite'
            className='mt-0.5 block min-w-0 text-body-small wrap-break-word text-muted-foreground'
          >
            {status}
          </span>
        )}
      </div>
      <Switch
        id={id}
        className='relative z-10'
        checked={checked}
        disabled={disabled}
        aria-describedby={status ? statusId : undefined}
        onCheckedChange={onCheckedChange}
        data-testid={switchTestId}
      />
    </div>
  );
}
