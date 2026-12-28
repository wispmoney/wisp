import {LoaderCircle, X} from 'lucide-react';
import {type ComponentProps, type ReactNode, type Ref, createContext, use, useId} from 'react';

import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';

import {marksSelecting} from './page-marks';
import {WidestLabel} from './widest-label';

const BAR_BUTTON = cn(
  'inline-flex min-h-touch items-center justify-center gap-bar-gap rounded-bar-action text-bar text-ink',
  'focus-inside hit-area press transition-[background-color,color,scale,opacity] duration-press hover-fill',
  '[&_svg]:size-bar-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);
const ACTION = cn(
  BAR_BUTTON,
  'px-bar-pad [&_svg]:text-action',
  'disabled:text-ink-quiet disabled:[&_svg]:text-ink-quiet',
);
const UNAVAILABLE = 'text-ink-quiet [&_svg]:text-ink-quiet';

const ReasonId = createContext<string | undefined>(undefined);

export type BarActionProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: ReactNode;
  unavailable?: boolean;
  busy?: boolean;
  now?: string;
  widest?: string;
  children: ReactNode;
};

export function BarAction({
  icon,
  unavailable = false,
  busy = false,
  now,
  widest,
  disabled,
  onClick,
  children,
  ...props
}: BarActionProps) {
  const reasonId = use(ReasonId);
  const isOff = reasonId !== undefined;
  return (
    <button
      type='button'
      disabled={disabled}
      aria-describedby={reasonId}
      aria-busy={busy || undefined}
      aria-disabled={busy || unavailable || isOff || undefined}
      onClick={busy || isOff ? undefined : onClick}
      className={cn(ACTION, 'flex-1 whitespace-nowrap', (unavailable || isOff) && UNAVAILABLE)}
      {...props}
    >
      <span className='grid place-items-center *:col-start-1 *:row-start-1'>
        {widest && (
          <span aria-hidden className='invisible -mx-bar-pad flex h-0 items-center gap-bar-gap'>
            {icon}
            {widest}
          </span>
        )}
        <span
          aria-hidden={now ? true : undefined}
          className={cn('flex items-center gap-bar-gap', now && 'invisible')}
        >
          {icon}
          {children}
        </span>
        {now && (
          <span className='-mx-bar-pad flex items-center gap-bar-gap'>
            {busy && <LoaderCircle aria-hidden className='motion-safe:animate-spin' />}
            {now}
          </span>
        )}
      </span>
    </button>
  );
}

const HEIGHT = '--spacing-bar-height';

function takeDockPlace(bar: HTMLDivElement) {
  const {body, documentElement} = document;
  const unmark = marksSelecting();
  const shareHeight = () => {
    const height = `${bar.offsetHeight}px`;
    const isUsual = getComputedStyle(documentElement).getPropertyValue(HEIGHT) === height;
    if (isUsual) body.style.removeProperty(HEIGHT);
    else body.style.setProperty(HEIGHT, height);
  };
  const observer = new ResizeObserver(shareHeight);
  observer.observe(bar);
  return () => {
    unmark();
    observer.disconnect();
    body.style.removeProperty(HEIGHT);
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
  sent?: string;
  reason?: string;
  widestLine?: string;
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
  sent,
  reason,
  widestLine,
  children,
  cancelRef,
  isFloating = true,
}: SelectionBarProps) {
  const explained = !sent && reason !== undefined;
  const statusLine = sent ?? reason;
  const line = statusLine ?? `${formatCount(selected)} selected`;
  const toggleAll = isAll ? onNone : onAll;
  const reasonId = useId();
  const all = `All ${formatCount(matching)}`;
  return (
    <div
      ref={isFloating ? takeDockPlace : undefined}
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
          className={cn(
            BAR_BUTTON,
            'min-w-touch disabled:opacity-50 max-wide:mr-1.5 max-wide:-ml-1.5',
          )}
        >
          <X aria-hidden />
        </button>
        <div className='grid flex-1 items-center'>
          <span
            id={reasonId}
            role='status'
            className='pointer-events-none col-start-1 row-start-1 justify-self-start text-bar-count tabular-nums wide:pr-2'
          >
            {line}
          </span>
          {widestLine && (
            <span
              aria-hidden
              className='invisible col-start-1 row-start-1 h-0 text-bar-count max-wide:hidden wide:pr-2'
            >
              {widestLine}
            </span>
          )}
          <div
            aria-hidden
            className='invisible col-start-1 row-start-1 flex items-center text-bar-count whitespace-nowrap tabular-nums wide:gap-1'
          >
            {formatCount(Math.max(matching, selected))} selected
            <span className='px-bar-pad text-bar-more wide:mx-1'>
              <WidestLabel labels={[all, 'Clear']}>{null}</WidestLabel>
            </span>
          </div>
          <div className='col-start-1 row-start-1 flex h-touch w-0 min-w-full flex-wrap content-start justify-end overflow-y-clip'>
            <span
              aria-hidden
              className='invisible mr-auto h-touch text-bar-count whitespace-nowrap tabular-nums'
            >
              {line}
            </span>
            <button
              type='button'
              aria-disabled={statusLine !== undefined || undefined}
              tabIndex={statusLine === undefined ? undefined : -1}
              onClick={statusLine === undefined ? toggleAll : undefined}
              className={cn(
                BAR_BUTTON,
                'px-bar-pad text-bar-more text-action tabular-nums underline-offset-3 [--color-row-hover:transparent] wide:mx-1',
                statusLine === undefined
                  ? 'hover:underline'
                  : cn('pointer-events-none', UNAVAILABLE),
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
        </div>
      </div>
      <div className='grid border-rule max-wide:border-t max-wide:pt-1 wide:border-l wide:pl-2.5 wide:max-roomy:short:border-t wide:max-roomy:short:border-l-0 wide:max-roomy:short:pt-1 wide:max-roomy:short:pl-0'>
        <div className='flex flex-wrap items-center wide:grid wide:auto-cols-fr wide:grid-flow-col wide:gap-1'>
          <ReasonId value={explained ? reasonId : undefined}>{children}</ReasonId>
        </div>
      </div>
    </div>
  );
}
