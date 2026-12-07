import {type ComponentProps, type ReactNode, useId} from 'react';

import {Switch} from '@/components/ui/switch';
import {cn} from '@/utils/cn';

const ROW = 'border-b border-border/60';

/** A panel's facts as label–value rows under hairlines: `PropertyRow` and `PropertySwitchRow` inside. */
export function PropertyList({className, ...props}: ComponentProps<'dl'>) {
  return <dl className={cn('min-w-0', className)} {...props} />;
}

type PropertyRowProps = {
  label: ReactNode;
  /** The field the label names, when the value is a control. */
  htmlFor?: string;
  /** Under the label: a field's saving state. */
  status?: ReactNode;
  /** `start` keeps the label on the first line of a value that grows, such as a text box. */
  align?: 'center' | 'start';
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
};

export function PropertyRow({
  label,
  htmlFor,
  status,
  align = 'center',
  children,
  className,
  'data-testid': testId,
}: PropertyRowProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        ROW,
        'grid min-h-11 grid-cols-[--spacing(26)_minmax(0,1fr)] gap-x-3 py-1.5',
        align === 'center' ? 'items-center' : 'items-start',
        className,
      )}
    >
      <dt
        className={cn(
          'min-w-0 text-body-small wrap-anywhere text-muted-foreground',
          align === 'start' && 'pt-1.5',
        )}
      >
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
        {status}
      </dt>
      <dd className='min-w-0 text-body wrap-anywhere'>{children}</dd>
    </div>
  );
}

type PropertySwitchRowProps = {
  label: string;
  /** One line under the label saying what the switch's state means; announced when it changes. */
  status: ReactNode;
  /** A way out under the status, such as handing the choice back. */
  action?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  'data-testid'?: string;
};

/** A switch as a row of the list. The label covers the row, so a tap anywhere on it flips the switch. */
export function PropertySwitchRow({
  label,
  status,
  action,
  checked,
  disabled,
  onCheckedChange,
  'data-testid': testId,
}: PropertySwitchRowProps) {
  const id = useId();
  return (
    <div data-testid={testId} className={cn(ROW, 'relative flex min-h-14 items-center gap-3 py-2')}>
      <dt className='min-w-0 flex-1'>
        <label
          htmlFor={id}
          className={cn(
            'block text-body after:absolute after:inset-0',
            !disabled && 'cursor-pointer',
          )}
        >
          {label}
        </label>
        <span
          id={`${id}-status`}
          aria-live='polite'
          className='mt-0.5 block text-body-small text-muted-foreground'
        >
          {status}
        </span>
        {action && <span className='relative z-10 -ml-2 block w-fit'>{action}</span>}
      </dt>
      <dd className='relative z-10 flex'>
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          aria-describedby={`${id}-status`}
          onCheckedChange={onCheckedChange}
        />
      </dd>
    </div>
  );
}
