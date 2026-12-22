import {LoaderCircle, X} from 'lucide-react';
import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

const BAR_BUTTON = cn(
  'inline-flex min-h-touch cursor-pointer items-center justify-center gap-bar-gap rounded-bar-action font-text text-bar text-ink',
  'hit-area press transition-[background-color,color,scale,opacity] duration-press hover-fill disabled:cursor-default aria-disabled:cursor-default',
  '[&_svg]:size-bar-glyph [&_svg]:shrink-0 [&_svg]:icon-stroke',
);

type BarActionProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: ReactNode;
  busy?: boolean;
  children: ReactNode;
};

export function BarAction({icon, busy = false, children, className, ...props}: BarActionProps) {
  return (
    <button
      type='button'
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={cn(
        BAR_BUTTON,
        'flex-1 px-bar-pad whitespace-nowrap disabled:text-ink-quiet [&_svg]:text-action disabled:[&_svg]:text-ink-quiet',
        className,
      )}
      {...props}
    >
      {busy ? <LoaderCircle aria-hidden className='motion-safe:animate-spin' /> : icon}
      {children}
    </button>
  );
}

type SelectionBarProps = {
  label: string;
  count: string;
  cancel: {label: string; disabled?: boolean; onPress: () => void};
  more: {label: string; onPress: () => void};
  instead?: ReactNode;
  children: ReactNode;
  cancelRef?: Ref<HTMLButtonElement>;
  className?: string;
};

export function SelectionBar({
  label,
  count,
  cancel,
  more,
  instead,
  children,
  cancelRef,
  className,
}: SelectionBarProps) {
  const replaced = Boolean(instead);
  return (
    <div role='group' aria-label={label} className={cn('selection-bar z-20', className)}>
      <div className='flex items-center wide:gap-1'>
        <button
          ref={cancelRef}
          type='button'
          aria-label={cancel.label}
          disabled={cancel.disabled}
          onClick={cancel.onPress}
          className={cn(BAR_BUTTON, 'min-w-touch disabled:opacity-50')}
        >
          <X aria-hidden />
        </button>
        <span role='status' className='mr-auto text-bar-count text-ink tabular-nums'>
          {count}
        </span>
        <button
          type='button'
          onClick={more.onPress}
          className={cn(
            BAR_BUTTON,
            'px-bar-pad text-action underline-offset-3 [--color-row-hover:transparent] hover:underline wide:mx-1',
            replaced && 'invisible',
          )}
        >
          {more.label}
        </button>
      </div>
      <div className='grid border-rule max-wide:border-t max-wide:pt-1 wide:border-l wide:pl-2.5'>
        <div
          className={cn(
            'col-start-1 row-start-1 flex flex-wrap items-center wide:gap-1',
            replaced && 'invisible',
          )}
        >
          {children}
        </div>
        {replaced && <div className='col-start-1 row-start-1 flex items-center'>{instead}</div>}
      </div>
    </div>
  );
}
