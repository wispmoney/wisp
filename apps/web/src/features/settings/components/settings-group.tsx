import {ChevronRight} from 'lucide-react';
import {ComponentPropsWithoutRef, ReactNode, forwardRef} from 'react';

import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

type SettingsGroupProps = {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
};

export function SettingsGroup({id, title, description, action, children}: SettingsGroupProps) {
  return (
    <section aria-labelledby={id}>
      {/* The description sits 2px under its title and the content 12px below; an action overhangs instead of
          stretching the heading. */}
      <div className='mb-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3'>
        <h2 id={id} className='min-w-0 text-card-title'>
          {title}
        </h2>
        {description && (
          <p className='col-start-1 mt-0.5 text-body-small text-muted-foreground'>{description}</p>
        )}
        {action && (
          <div className='col-start-2 row-span-2 row-start-1 flex h-0 items-center self-center'>
            {action}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

export function SettingsList({children}: {children: ReactNode}) {
  return <div className='divide-y overflow-hidden rounded-lg border bg-card'>{children}</div>;
}

type SettingsRowProps = {
  label: ReactNode;
  value?: ReactNode;
  /** Shown under the value, such as a link to the items the row counts. */
  children?: ReactNode;
  'data-testid'?: string;
};

export function SettingsRow({label, value, children, 'data-testid': testId}: SettingsRowProps) {
  return (
    <div className='min-h-16 px-4 py-3' data-testid={testId}>
      <p className='text-body font-medium'>{label}</p>
      {value && (
        <p className='mt-0.5 text-body-small wrap-break-word text-muted-foreground'>{value}</p>
      )}
      {children}
    </div>
  );
}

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

type SettingsSwitchRowProps = {
  label: ReactNode;
  value?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  'data-testid'?: string;
};

export function SettingsSwitchRow({
  label,
  value,
  checked,
  disabled,
  onCheckedChange,
  'data-testid': testId,
}: SettingsSwitchRowProps) {
  return (
    <label
      className={cn(
        'flex min-h-16 touch-manipulation items-center justify-between gap-4 px-4 py-3 transition-colors',
        disabled ? 'cursor-default' : 'cursor-pointer hover:wash-hover',
      )}
    >
      <span className='min-w-0'>
        <span className='block text-body font-medium'>{label}</span>
        {value && (
          <span className='mt-0.5 block text-body-small wrap-break-word text-muted-foreground'>
            {value}
          </span>
        )}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        data-testid={testId}
      />
    </label>
  );
}
