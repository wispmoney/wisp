import {CloudOff, LoaderCircle, X} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, createContext, use, useId} from 'react';

import {cn} from '@/utils/cn';

import {WidestLabel} from './widest-label';

const BAR_BUTTON = cn(
  'inline-flex min-h-touch cursor-pointer items-center justify-center gap-bar-gap rounded-bar-action text-bar text-ink',
  'hit-area press transition-[background-color,color,scale,opacity] duration-press hover-fill disabled:cursor-default aria-disabled:cursor-default',
  '[--spacing-focus-offset:var(--spacing-focus-inset)] [&_svg]:size-bar-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);
const ACTION = cn(
  BAR_BUTTON,
  'px-bar-pad [&_svg]:text-action',
  'disabled:text-ink-quiet disabled:[&_svg]:text-ink-quiet',
);
const UNAVAILABLE = 'text-ink-quiet [&_svg]:text-ink-quiet';

const ReasonId = createContext<string | undefined>(undefined);

type BarActionProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: ReactNode;
  unavailable?: boolean;
  children: ReactNode;
};

export function BarAction({
  icon,
  unavailable = false,
  disabled,
  children,
  ...props
}: BarActionProps) {
  const reasonId = use(ReasonId);
  return (
    <button
      type='button'
      disabled={disabled || reasonId !== undefined}
      aria-describedby={reasonId}
      aria-disabled={unavailable || undefined}
      className={cn(ACTION, 'flex-1 whitespace-nowrap', unavailable && UNAVAILABLE)}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

type BarStateProps = {
  icon: ReactNode;
  busy?: boolean;
  unavailable?: boolean;
  onPress?: () => void;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
};

export function BarState({
  icon,
  busy = false,
  unavailable = false,
  onPress,
  ref,
  children,
}: BarStateProps) {
  const isWaiting = busy || unavailable;
  return (
    <button
      ref={ref}
      type='button'
      aria-busy={busy || undefined}
      aria-disabled={isWaiting || undefined}
      onClick={isWaiting ? undefined : onPress}
      className={cn(ACTION, 'w-full', unavailable && UNAVAILABLE)}
    >
      {busy ? <LoaderCircle aria-hidden className='motion-safe:animate-spin' /> : icon}
      <span className='text-left'>{children}</span>
    </button>
  );
}

function shareHeight(bar: HTMLDivElement) {
  const {style} = document.body;
  const observer = new ResizeObserver(() =>
    style.setProperty('--spacing-bar-height', `${bar.offsetHeight}px`),
  );
  observer.observe(bar);
  return () => {
    observer.disconnect();
    style.removeProperty('--spacing-bar-height');
  };
}

type SelectionBarProps = {
  label: string;
  selected: number;
  matching: number;
  isAll: boolean;
  onAll: () => void;
  onNone: () => void;
  onCancel: () => void;
  isCancelDisabled?: boolean;
  instead?: ReactNode;
  reason?: string;
  children: ReactNode;
  cancelRef?: Ref<HTMLButtonElement>;
  isFloating?: boolean;
};

export function SelectionBar({
  label,
  selected,
  matching,
  isAll,
  onAll,
  onNone,
  onCancel,
  isCancelDisabled = false,
  instead,
  reason,
  children,
  cancelRef,
  isFloating = true,
}: SelectionBarProps) {
  const replaced = Boolean(instead);
  const explained = !replaced && reason !== undefined;
  const reasonId = useId();
  const all = `All ${matching.toLocaleString()}`;
  return (
    <div
      ref={isFloating ? shareHeight : undefined}
      data-selection-bar={isFloating ? '' : undefined}
      role='group'
      aria-label={label}
      className={cn('selection-bar z-20 font-text text-ink', !isFloating && 'static!')}
    >
      <div className='flex items-center wide:gap-1'>
        <button
          ref={cancelRef}
          type='button'
          aria-label='Cancel selection'
          disabled={isCancelDisabled}
          onClick={onCancel}
          className={cn(BAR_BUTTON, 'min-w-touch disabled:opacity-50')}
        >
          <X aria-hidden />
        </button>
        <span role='status' className='mr-auto text-bar-count tabular-nums'>
          <WidestLabel labels={[`${Math.max(matching, selected).toLocaleString()} selected`]}>
            {selected.toLocaleString()} selected
          </WidestLabel>
        </span>
        <button
          type='button'
          onClick={isAll ? onNone : onAll}
          className={cn(
            BAR_BUTTON,
            'px-bar-pad text-bar-more text-action tabular-nums underline-offset-3 [--color-row-hover:transparent] hover:underline wide:mx-1',
            replaced && 'invisible',
          )}
        >
          <WidestLabel
            labels={[all, 'Clear']}
            className='justify-items-end wide:justify-items-center'
          >
            {isAll ? 'Clear' : all}
          </WidestLabel>
        </button>
      </div>
      <div className='grid border-rule max-wide:border-t max-wide:pt-1 wide:border-l wide:pl-2.5'>
        <div
          className={cn(
            'col-start-1 row-start-1 flex flex-wrap items-center wide:grid wide:auto-cols-fr wide:grid-flow-col wide:gap-1',
            replaced && 'invisible',
            explained && 'pointer-events-none opacity-0',
          )}
        >
          <ReasonId value={explained ? reasonId : undefined}>{children}</ReasonId>
        </div>
        {explained && (
          <p
            id={reasonId}
            className='col-start-1 row-start-1 flex items-center justify-center gap-bar-gap px-bar-pad text-bar text-ink-quiet'
          >
            <CloudOff aria-hidden className='size-bar-glyph shrink-0 icon-stroke' />
            {reason}
          </p>
        )}
        {replaced && <div className='col-start-1 row-start-1 flex items-center'>{instead}</div>}
      </div>
    </div>
  );
}
