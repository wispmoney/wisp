import type {LucideIcon} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, useId} from 'react';

import {Label} from '@/components/ui/label';
import {cn} from '@/utils/cn';

const ROW = 'border-b border-border/60';

export const GROUP_TITLE = 'text-body-small font-medium text-muted-foreground';
export const GROUP_LINE =
  'flex min-h-9 flex-wrap items-end gap-x-2 border-b border-border/60 pb-1.5';

export const PROPERTY_VALUE_HEIGHT = 'min-h-8 max-sm:min-h-11 pointer-coarse:min-h-11';

export const PROPERTY_FIELD = '-ml-[calc(--spacing(3)+1px)] min-w-0';

type PropertyHeaderProps = {
  kind?: {icon: LucideIcon; label: string};
  amount?: ReactNode;
  amountClassName?: string;
  longAmount?: boolean;
  amountTestId?: string;
  tile: ReactNode;
  title: ReactNode;
  caption?: ReactNode;
  underBack?: boolean;
};

export function PropertyHeader({
  kind,
  amount,
  amountClassName,
  longAmount = false,
  amountTestId,
  tile,
  title,
  caption,
  underBack = false,
}: PropertyHeaderProps) {
  return (
    <header className='grid gap-2 pr-10'>
      {kind && (
        <p
          className={cn(
            '-mt-1 flex items-center gap-1.5 text-body-small text-muted-foreground',
            underBack && 'pl-10',
          )}
        >
          <kind.icon aria-hidden='true' className='size-4 shrink-0' />
          {kind.label}
        </p>
      )}
      {amount !== undefined && (
        <p
          data-testid={amountTestId}
          className={cn(
            'max-w-full numeric text-3xl leading-tight font-medium tracking-tight wrap-anywhere',
            longAmount && 'text-xl @[18rem]:text-2xl @[24rem]:text-3xl',
            amountClassName,
          )}
        >
          {amount}
        </p>
      )}
      <div className='flex min-w-0 items-center gap-2.5'>
        {tile}
        {title}
      </div>
      {caption !== undefined && (
        <p className='truncate text-body-small text-muted-foreground'>{caption}</p>
      )}
    </header>
  );
}

export function PropertyTitle({
  className,
  ref,
  ...props
}: ComponentProps<'h2'> & {ref?: Ref<HTMLHeadingElement>}) {
  return (
    <h2
      ref={ref}
      className={cn('line-clamp-2 min-w-0 text-body font-medium wrap-anywhere', className)}
      {...props}
    />
  );
}

export function PropertyList({className, ...props}: ComponentProps<'dl'>) {
  return <dl className={cn('min-w-0', className)} {...props} />;
}

type PropertyRowProps = {
  id?: string;
  label: ReactNode;
  htmlFor?: string;
  align?: 'center' | 'start';
  fill?: boolean;
  stackOnPhone?: boolean;
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
};

export function PropertyRow({
  id,
  label,
  htmlFor,
  align = 'center',
  fill = false,
  stackOnPhone = false,
  children,
  className,
  'data-testid': testId,
}: PropertyRowProps) {
  return (
    <div
      id={id}
      data-testid={testId}
      className={cn(
        ROW,
        'grid min-h-11 gap-x-3 py-1.5',
        fill ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[--spacing(26)_minmax(0,1fr)]',
        align === 'center' ? 'items-center' : 'items-start',
        stackOnPhone && 'max-sm:grid-cols-1 max-sm:gap-y-1 max-sm:py-2',
        className,
      )}
    >
      <dt
        className={cn(
          'min-w-0 wrap-anywhere',
          fill ? 'text-body' : 'text-body-small text-muted-foreground',
          align === 'start' && 'pt-1.5 max-sm:pt-3 pointer-coarse:pt-3',
        )}
      >
        {htmlFor ? (
          <Label variant='inherit' htmlFor={htmlFor}>
            {label}
          </Label>
        ) : (
          label
        )}
      </dt>
      <dd
        className={cn(
          'grid min-w-0 grid-cols-[minmax(0,1fr)] content-center text-body wrap-anywhere',
          PROPERTY_VALUE_HEIGHT,
        )}
      >
        {children}
      </dd>
    </div>
  );
}

type PropertyGroupProps = {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  'data-testid'?: string;
};

export function GroupHeading({
  id,
  as: Title = 'h3',
  title,
  description,
  action,
}: Pick<PropertyGroupProps, 'title' | 'description' | 'action'> & {
  id: string;
  as?: 'h3' | 'p';
}) {
  return (
    <>
      <div className={GROUP_LINE}>
        <Title id={id} className={cn(GROUP_TITLE, 'flex-1 whitespace-nowrap')}>
          {title}
        </Title>
        {action && (
          <div className='-my-1 -mr-2 flex shrink-0 max-sm:-my-3 pointer-coarse:-my-3'>
            {action}
          </div>
        )}
      </div>
      {description && (
        <p className='border-b border-border/60 py-2 text-body-small text-muted-foreground'>
          {description}
        </p>
      )}
    </>
  );
}

export function PropertyGroup({
  title,
  description,
  action,
  children,
  'data-testid': testId,
}: PropertyGroupProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid={testId}
      className='mt-8 min-w-0 first:mt-0 first:pt-0.75'
    >
      <GroupHeading id={headingId} title={title} description={description} action={action} />
      {children}
    </section>
  );
}
