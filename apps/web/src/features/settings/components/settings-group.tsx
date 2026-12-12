import {ChevronRight} from 'lucide-react';
import {ComponentPropsWithoutRef, ReactNode, forwardRef} from 'react';

import {cn} from '@/utils/cn';

type SettingsRowButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'value'> & {
  label: ReactNode;
  value?: ReactNode;
  tone?: 'default' | 'destructive' | 'create';
  /** Leads the row; an action row with one acts in place, so it has no chevron. */
  icon?: ReactNode;
};

export const SettingsRowButton = forwardRef<HTMLButtonElement, SettingsRowButtonProps>(
  ({label, value, tone = 'default', icon, className, ...props}, ref) => (
    <button
      ref={ref}
      type='button'
      className={cn(
        'flex min-h-16 w-full touch-manipulation items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {icon}
      <span className={cn('min-w-0', icon && 'flex-1')}>
        <span
          className={cn(
            'block text-body font-medium',
            tone === 'destructive' && 'text-destructive',
            tone === 'create' && 'text-primary',
          )}
        >
          {label}
        </span>
        {value && (
          <span className='mt-0.5 block text-body-small wrap-break-word text-muted-foreground'>
            {value}
          </span>
        )}
      </span>
      {tone === 'default' && !icon && (
        <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
      )}
    </button>
  ),
);
SettingsRowButton.displayName = 'SettingsRowButton';
