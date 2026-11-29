import {ChevronRight} from 'lucide-react';
import {ComponentPropsWithoutRef, ReactNode, forwardRef} from 'react';

import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

type SettingsGroupProps = {
  id: string;
  title: string;
  description?: ReactNode;
  /** A group-level action, such as creating an item, beside the heading. */
  action?: ReactNode;
  children: ReactNode;
};

/** A titled settings group: a small heading, optional one-line context, and an optional action beside them. */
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

/** Rows of one group share a single bordered surface, the same pattern as bank account lists. */
export function SettingsList({children}: {children: ReactNode}) {
  return <div className='divide-y overflow-hidden rounded-lg border bg-card'>{children}</div>;
}

type SettingsRowProps = {
  label: ReactNode;
  value?: ReactNode;
};

/** A row that only shows its value, such as a setting still loading or one this device can't change. */
export function SettingsRow({label, value}: SettingsRowProps) {
  return (
    <div className='min-h-16 px-4 py-3'>
      <p className='text-body font-medium'>{label}</p>
      {value && (
        <p className='mt-0.5 text-body-small wrap-break-word text-muted-foreground'>{value}</p>
      )}
    </div>
  );
}

type SettingsRowButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'value'> & {
  label: ReactNode;
  value?: ReactNode;
  /**
   * `destructive`: an action that ends or removes something, in red with no chevron. `create`: a list's closing row that
   * adds an item to it, in the primary colour with no chevron.
   */
  tone?: 'default' | 'destructive' | 'create';
};

/**
 * A whole row that opens its edit sheet or runs its action, as in the phone section list: the label over the current
 * value, and a chevron when it opens something.
 */
export const SettingsRowButton = forwardRef<HTMLButtonElement, SettingsRowButtonProps>(
  ({label, value, tone = 'default', className, ...props}, ref) => (
    <button
      ref={ref}
      type='button'
      className={cn(
        'flex min-h-16 w-full touch-manipulation items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span className='min-w-0'>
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
      {tone === 'default' && (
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

/** A setting that turns on and off in place: the whole row toggles its switch. */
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
        disabled ? 'cursor-default' : 'cursor-pointer hover:bg-sunk',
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
