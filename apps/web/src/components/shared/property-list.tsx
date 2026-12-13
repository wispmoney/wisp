import type {LucideIcon} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, useId} from 'react';

import {Label} from '@/components/ui/label';
import {cn} from '@/utils/cn';

const ROW = 'border-b border-border/60';

/** A group's title, and the grey line it sits on, for a group of rows or of links. */
export const GROUP_TITLE = 'text-body-small font-medium text-muted-foreground';
export const GROUP_LINE =
  'flex min-h-9 flex-wrap items-end gap-x-2 border-b border-border/60 pb-1.5';

/** A properties panel value's height, a field's (44px on touch), so every row is as tall as one with a field. */
export const PROPERTY_VALUE_HEIGHT = 'min-h-8 max-sm:min-h-11 pointer-coarse:min-h-11';

/** Wraps a row's field: its box starts early by its padding and border, so its text lines up with the other rows' values. */
export const PROPERTY_FIELD = '-ml-[calc(--spacing(3)+1px)] min-w-0';

type PropertyHeaderProps = {
  /** What the panel shows, as an icon and a label ("Transaction") above the amount. */
  kind?: {icon: LucideIcon; label: string};
  /** The headline amount; nothing while there is none to show. */
  amount?: ReactNode;
  amountClassName?: string;
  /** Past twelve characters ("-€123,456.78") the amount steps down in a narrow panel, so it stays on one line. */
  longAmount?: boolean;
  amountTestId?: string;
  tile: ReactNode;
  /** The panel's name, a `PropertyTitle`. */
  title: ReactNode;
  /** One muted line under the name. */
  caption?: ReactNode;
  /** A corner Back sits at the start of the kind line, which then starts past it, so the header keeps its place. */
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
      {caption !== undefined && <p className='text-body-small text-muted-foreground'>{caption}</p>}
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

/** A panel's facts as label–value rows under hairlines: `PropertyRow` inside. */
export function PropertyList({className, ...props}: ComponentProps<'dl'>) {
  return <dl className={cn('min-w-0', className)} {...props} />;
}

type PropertyRowProps = {
  id?: string;
  label: ReactNode;
  /** The field the label names, when the value is a control. */
  htmlFor?: string;
  /** `start` keeps the label level with the first line of a value that grows: a field, then more lines. */
  align?: 'center' | 'start';
  /** The label is the fact itself, a name beside its amount: it takes the room, and the value its own width. */
  fill?: boolean;
  /** On a phone the value needs the row's whole width, so the label goes above it. */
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
  /** A muted line under the heading, saying what the rows have in common. */
  description?: ReactNode;
  /** A `TextAction` at the end of the heading line, such as "All". */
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
          // The margins keep the line's height, and the action's text level with its end.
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

/** Rows under a grey heading line, the quiet stand-in for a titled card; groups after the first keep a gap above. */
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
      // First in a panel, its title sits level with a first row's label, so switching panels moves nothing.
      className='mt-8 min-w-0 first:mt-0 first:pt-0.75'
    >
      <GroupHeading id={headingId} title={title} description={description} action={action} />
      {children}
    </section>
  );
}
