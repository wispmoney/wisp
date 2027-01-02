import {Link, type LinkComponentProps} from '@tanstack/react-router';
import {LoaderCircle} from 'lucide-react';
import type {ComponentProps, MouseEvent, ReactNode} from 'react';

import {useIgnoresPressBegunWhile} from '@/hooks/use-press-while-locked';
import {cn} from '@/utils/cn';

import {MoneyWords} from './figure';
import {IconInLine} from './icon-in-line';
import {
  BAR_BUTTON,
  BAR_LINK,
  IN_SENTENCE,
  LIST_LOOK,
  NOTE_LOOK,
  PRESSABLE,
  QUIET_LOOK,
  TEXT_LOOK,
  TEXT_ROOM,
  TEXT_STATES,
  TEXT_VARIANT,
} from './text-look';

const LABEL_ALIGN = {
  primary: 'justify-items-center',
  negative: 'justify-items-center',
  quiet: 'justify-items-center',
  soft: 'justify-items-center',
  period: 'justify-items-start',
  note: 'justify-items-start',
  text: 'justify-items-start',
  inline: 'justify-items-start',
  sentence: 'justify-items-start',
  bar: 'justify-items-end',
  header: 'justify-items-center',
  field: 'justify-items-center',
} as const;

const FILLED = cn(
  'focus-outside flex min-h-input w-full justify-center gap-2.5 rounded-action px-4 py-button-room text-center text-button text-balance text-on-action',
  'enabled:not-aria-disabled:hover:brightness-93 [a&]:hover:brightness-93 disabled:opacity-50',
  'aria-disabled:not-aria-busy:opacity-50 [&_svg]:size-4.5',
  'forced-edge',
);

const SOFT = cn(
  'focus-inside min-h-control gap-soft-gap rounded-action bg-surface px-3.25 text-control text-ink',
  'wide:border-(length:--spacing-hairline) wide:border-rule wide:bg-paper wide:[--hit-border:var(--spacing-hairline)] wide:enabled:not-aria-disabled:hover:text-action',
  'disabled:opacity-50 aria-disabled:not-aria-busy:opacity-50 [&_svg]:size-soft-glyph',
);

const SENTENCE_LOOK =
  'hit-area hit-words rounded-focus text-action underline decoration-action/25 underline-offset-3 focus-ring focus-inside hover:decoration-action active:bg-tint';

const VARIANTS = {
  primary: cn(FILLED, 'bg-action'),
  negative: cn(FILLED, 'bg-negative [--press-opacity:var(--press-opacity-readable)]'),
  quiet: cn(FILLED, 'bg-surface text-ink [--press-opacity:var(--press-opacity-readable)]'),
  soft: cn(SOFT, 'forced-edge'),
  period: cn(
    SOFT,
    'max-wide:min-w-control max-wide:justify-center max-wide:bg-transparent max-wide:px-1.5 max-wide:py-1 max-wide:[&>.icon-line]:hidden',
  ),
  field: cn(
    'focus-inside min-h-field min-w-field justify-center rounded-field bg-surface text-scope text-ink wide:gap-2.25 wide:px-4',
    'data-active:bg-tint data-active:text-action enabled:not-aria-disabled:hover:text-action disabled:opacity-50',
    'aria-disabled:not-aria-busy:opacity-50 [&_svg]:size-glyph',
    'forced-edge',
  ),
  text: TEXT_VARIANT,
  note: cn(
    'hit-text focus-inside',
    NOTE_LOOK,
    'min-h-link gap-1.5 text-left text-meta [&_svg]:size-4',
  ),
  inline: cn(
    'focus-inside -mx-1.5 min-h-inline-action gap-link-gap rounded-focus px-1.5 leading-snug text-action underline-offset-3',
    IN_SENTENCE,
    TEXT_STATES,
    'focus-ring [&_svg]:size-4',
  ),
  sentence: cn(SENTENCE_LOOK, 'text-[length:inherit] tracking-[inherit]'),
  bar: BAR_BUTTON,
  header: cn(
    'focus-inside min-h-control gap-link-gap rounded-focus px-2.5 text-link text-action underline-offset-3 [&_svg]:size-4',
    'wide:min-h-layer-button wide:text-control aria-expanded:bg-tint',
    TEXT_STATES,
  ),
} as const;

const WIDTHS = {
  full: undefined,
  content: 'w-auto [a&]:w-fit px-[min(--spacing(6),6.2vw)]',
  'content-when-wide': 'wide:w-auto wide:px-6',
} as const;
const LABEL_LOOKS = {
  long: 'px-2 text-button-long',
  count: 'px-2 text-button-count',
} as const;
const WHY_OFF = 'bg-surface text-button-long text-ink-soft disabled:opacity-100';
const WHY_OFF_IN_BAR =
  'min-w-0 py-0 text-right text-[length:min(1em,4vw)] leading-[1.1] whitespace-normal';
const WHY_OFF_SIDES = {full: 'px-2', content: 'px-4', 'content-when-wide': 'px-2'} as const;
const WAITS_AT = {
  middle: 'left-1/2 -translate-x-1/2',
  start: cn(
    'inset-x-0 justify-center before:w-bleed before:min-w-ring-room before:shrink-2',
    'after:w-ring-gap after:min-w-ring-room after:grow',
  ),
} as const;
const TEXT_HEIGHTS = {
  row: TEXT_ROOM,
  line: 'min-h-6',
  filled:
    'mx-0 min-h-input w-full justify-center gap-2.5 px-4 py-button-room text-center text-button text-balance [&_svg]:size-4.5',
} as const;
const TONES = {
  action: undefined,
  quiet: 'text-ink-quiet',
  negative: 'text-negative',
  ink: 'text-ink aria-disabled:not-aria-busy:text-ink aria-disabled:opacity-50',
} as const;
const BLEEDS = {
  both: undefined,
  start: 'mr-0',
  end: 'ml-0',
  words: cn(
    '-mx-0.75 min-h-0 px-0.75 leading-[inherit] max-wide:hit-touch [&>.icon-line:last-child]:-mr-1',
    IN_SENTENCE,
  ),
} as const;
const SIZES = {
  regular: undefined,
  compact:
    'min-h-control shrink-0 whitespace-nowrap max-wide:px-compact-side max-wide:text-control max-wide:[&>.icon-line]:hidden',
} as const;
type FilledSize = {width?: keyof typeof WIDTHS; size?: keyof typeof SIZES};
const LINK_FILLS = {
  action: VARIANTS.primary,
  ink: cn(FILLED, 'bg-ink text-paper'),
  outlined: cn(
    FILLED,
    'border-(length:--spacing-hairline) border-field-edge bg-paper text-ink [--hit-border:var(--spacing-hairline)] [--press-opacity:var(--press-opacity-readable)]',
  ),
} as const;

const TEXT_LINK = cn(
  'inline-flex items-center font-text transition-[color,scale,opacity] duration-press',
  PRESSABLE,
);
const LINK_HEIGHTS = {
  row: TEXT_ROOM,
  label: 'min-h-link items-end pb-1.5 wide:pointer-coarse:mb-1.25 wide:pointer-coarse:pb-0.25',
} as const;
const LINK_LOOKS = {
  action: cn(TEXT_LOOK, 'hover:underline'),
  quiet: QUIET_LOOK,
} as const;

type LinkText = string | readonly (string | number)[];
type LinkWordsProps = {trailingIcon?: ReactNode; children: LinkText};

export function LinkWords({trailingIcon, children}: LinkWordsProps) {
  const words = [children].flat().join('');
  const lastWord = trailingIcon ? words.lastIndexOf(' ') + 1 : words.length;
  return (
    <span className='min-w-0 font-text'>
      <MoneyWords size='link'>{words.slice(0, lastWord)}</MoneyWords>
      {trailingIcon && (
        <span className='whitespace-nowrap [&_svg]:icon-level [&_svg]:ml-link-gap'>
          <MoneyWords size='link'>{words.slice(lastWord)}</MoneyWords>
          {trailingIcon}
        </span>
      )}
    </span>
  );
}

export function TextLink({
  look = 'action',
  height = 'row',
  className,
  icon,
  trailingIcon,
  children,
  ...props
}: Omit<LinkComponentProps<'a'>, 'children'> & {
  look?: keyof typeof LINK_LOOKS;
  icon?: ReactNode;
  height?: keyof typeof LINK_HEIGHTS;
} & LinkWordsProps) {
  return (
    <Link
      data-variant={look === 'action' ? 'text' : undefined}
      className={cn(
        TEXT_LINK,
        LINK_LOOKS[look],
        look === 'action' && LINK_HEIGHTS[height],
        className,
      )}
      {...props}
    >
      <IconInLine>{icon}</IconInLine>
      <LinkWords trailingIcon={trailingIcon}>{children}</LinkWords>
    </Link>
  );
}

export function ListAnchor(
  props: Omit<ComponentProps<'a'>, 'href' | 'className'> & {href: string},
) {
  return <a className={cn(TEXT_LINK, LIST_LOOK, 'flex')} {...props} />;
}

export function ButtonLink({
  icon,
  trailingIcon,
  tone = 'action',
  width = 'full',
  size = 'regular',
  className,
  children,
  ...props
}: Omit<LinkComponentProps<'a'>, 'children'> &
  FilledSize & {
    tone?: keyof typeof LINK_FILLS;
    icon?: ReactNode;
    trailingIcon?: ReactNode;
    children: ReactNode;
  }) {
  return (
    <Link
      data-variant='primary'
      className={cn(
        'inline-flex items-center font-text transition-[scale,opacity,filter] duration-press',
        PRESSABLE,
        LINK_FILLS[tone],
        WIDTHS[width],
        SIZES[size],
        className,
      )}
      {...props}
    >
      <IconInLine>{icon}</IconInLine>
      <span className='min-w-0 wrap-anywhere'>{children}</span>
      <IconInLine>{trailingIcon}</IconInLine>
    </Link>
  );
}

const INLINE_LOOKS = {
  action: SENTENCE_LOOK,
  note: cn(NOTE_LOOK, 'hit-area hit-words focus-ring focus-outside active:bg-tint'),
  bar: cn(PRESSABLE, 'transition-[scale,opacity] duration-press', BAR_LINK),
} as const;

const INLINE_LINK = {
  'data-variant': 'inline',
  className: SENTENCE_LOOK,
} as const;

export function InlineLink({
  look = 'action',
  className,
  children,
  ...props
}: Omit<LinkComponentProps<'a'>, 'children'> & {
  look?: keyof typeof INLINE_LOOKS;
  children: ReactNode;
}) {
  return (
    <Link
      data-variant={look === 'bar' ? 'bar' : 'inline'}
      className={cn(INLINE_LOOKS[look], className)}
      {...props}
    >
      <span>{children}</span>
    </Link>
  );
}

export function InlineAnchor({
  children,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'className'> & {href: string}) {
  return (
    <a {...INLINE_LINK} {...props}>
      <span>{children}</span>
    </a>
  );
}

type ButtonVariant = keyof typeof VARIANTS;

type ButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon?: ReactNode;
  iconClassName?: string;
  trailingIcon?: ReactNode;
  busy?: boolean;
  busyLabel?: string;
  failed?: boolean;
  locked?: boolean;
  children: ReactNode;
} & (
    | ({
        variant?: 'primary' | 'negative' | 'quiet';
        waitsAt?: undefined;
        bleeds?: undefined;
        height?: undefined;
        labelLook?: keyof typeof LABEL_LOOKS;
        whyOff?: string;
        tone?: undefined;
      } & FilledSize)
    | {
        variant: 'text';
        width?: undefined;
        size?: undefined;
        waitsAt?: keyof typeof WAITS_AT;
        bleeds?: keyof typeof BLEEDS;
        height?: keyof typeof TEXT_HEIGHTS;
        labelLook?: undefined;
        whyOff?: undefined;
        tone?: keyof typeof TONES;
      }
    | {
        variant: 'bar';
        width?: undefined;
        size?: undefined;
        waitsAt?: undefined;
        bleeds?: undefined;
        height?: undefined;
        labelLook?: undefined;
        whyOff?: string;
        tone?: undefined;
      }
    | {
        variant: Exclude<ButtonVariant, 'primary' | 'negative' | 'quiet' | 'text' | 'bar'>;
        width?: undefined;
        size?: undefined;
        waitsAt?: undefined;
        bleeds?: undefined;
        height?: undefined;
        labelLook?: undefined;
        whyOff?: undefined;
        tone?: undefined;
      }
  );

const ignore = (event: MouseEvent<HTMLButtonElement>) => event.preventDefault();
const STACKED = 'col-start-1 row-start-1';

export function Button({
  variant = 'primary',
  icon,
  iconClassName,
  trailingIcon,
  busy = false,
  busyLabel,
  failed,
  locked = false,
  waitsAt,
  bleeds = 'both',
  height = 'row',
  tone = 'action',
  width = 'full',
  size = 'regular',
  labelLook,
  whyOff,
  className,
  children,
  onClick,
  disabled = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const reason = busy ? undefined : whyOff;
  const isOff = disabled || reason !== undefined;
  const isUnavailable = isOff || busy || locked || String(props['aria-disabled']) === 'true';
  const ignoresLockedPress = useIgnoresPressBegunWhile(isUnavailable);
  const waitingLabel = busyLabel || undefined;
  const retries = failed === true && !busy && !locked && !isOff;
  const spinner = <LoaderCircle aria-hidden className='motion-safe:animate-spin' />;
  const inPlace = (
    <>
      <span
        aria-hidden={busy || undefined}
        className={cn('flex items-center [gap:inherit]', busy && 'opacity-0')}
      >
        <IconInLine className={iconClassName}>{icon}</IconInLine>
        {children}
      </span>
      {busy && (
        <span
          className={cn(
            'absolute inset-y-0 flex items-center whitespace-nowrap',
            waitsAt && WAITS_AT[waitsAt],
          )}
        >
          <span className='shrink-0'>{waitingLabel}</span>
        </span>
      )}
    </>
  );
  const textAlign = bleeds === 'end' ? 'justify-items-end' : LABEL_ALIGN[variant];
  const align = height === 'filled' ? 'justify-items-center' : textAlign;
  const stacked = (
    <>
      <IconInLine className={busy ? undefined : iconClassName}>
        {busy && icon ? spinner : icon}
      </IconInLine>
      <span
        className={cn(
          'relative grid min-w-0 items-center',
          align,
          (variant === 'primary' || variant === 'negative') && 'wrap-anywhere',
        )}
      >
        <span
          aria-hidden={(busy && waitingLabel !== undefined) || retries || undefined}
          className={cn(
            STACKED,
            (retries || (busy && (waitingLabel !== undefined || !icon))) && 'opacity-0',
          )}
        >
          {reason ?? children}
        </span>
        {waitingLabel !== undefined && (
          <span
            aria-hidden={!busy || undefined}
            className={cn(
              STACKED,
              !busy && 'opacity-0',
              (variant === 'inline' || variant === 'sentence') && 'whitespace-nowrap',
            )}
          >
            {waitingLabel}
          </span>
        )}
        {failed !== undefined && (
          <span
            aria-hidden={!retries || undefined}
            className={cn(STACKED, !retries && 'opacity-0')}
          >
            Try again
          </span>
        )}
        {busy && !icon && waitingLabel === undefined && (
          <span className='absolute inset-0 grid place-items-center'>{spinner}</span>
        )}
      </span>
    </>
  );
  return (
    <button
      type={type}
      disabled={isOff}
      aria-busy={busy || undefined}
      data-variant={variant}
      aria-disabled={busy || locked || undefined}
      onClick={busy || locked ? ignore : onClick}
      className={cn(
        'inline-flex items-center font-text',
        'transition-[background-color,color,scale,opacity,filter] duration-press',
        PRESSABLE,
        VARIANTS[variant],
        variant === 'text' && [TEXT_HEIGHTS[height], TONES[tone]],
        WIDTHS[width],
        labelLook && LABEL_LOOKS[labelLook],
        reason !== undefined &&
          (variant === 'bar' ? WHY_OFF_IN_BAR : [WHY_OFF, WHY_OFF_SIDES[width]]),
        SIZES[size],
        BLEEDS[bleeds],
        className,
      )}
      {...ignoresLockedPress}
      {...props}
    >
      {waitsAt ? inPlace : stacked}
      <IconInLine>{trailingIcon}</IconInLine>
    </button>
  );
}

export function InlineAction(
  props: Omit<ComponentProps<'button'>, 'children'> & {
    busy?: boolean;
    busyLabel?: string;
    children: ReactNode;
  },
) {
  return (
    <>
      <span className='[word-spacing:--spacing(2.25)]'> </span>
      <Button variant='inline' {...props} />
    </>
  );
}
