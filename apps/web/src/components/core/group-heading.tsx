import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

type GroupHeadingProps = {
  title: ReactNode;
  icon?: ReactNode;
  tone?: 'ink' | 'attention';
  value?: ReactNode;
  action?: ReactNode;
};

export function GroupHeading({title, icon, tone = 'ink', value, action}: GroupHeadingProps) {
  return (
    <header
      data-group-heading
      className='pinned-paper top-(--group-top,0px) z-10 flex min-h-group-head flex-wrap content-center items-center justify-between gap-x-3 border-t border-rule font-text short:top-auto'
    >
      <h2
        className={cn(
          'min-w-0 pt-display-top font-display text-group-title text-[length:var(--text-group-title-fit)] wrap-anywhere',
          icon && 'flex items-baseline gap-1.5 [&_svg]:beside-serif',
          tone === 'attention' ? 'text-attention' : 'text-ink',
        )}
      >
        {icon}
        {icon ? <span className='min-w-0'>{title}</span> : title}
      </h2>
      {(value || action) && (
        <span className='flex items-center gap-x-3'>
          {value && (
            <span className='text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
              {value}
            </span>
          )}
          {action}
        </span>
      )}
    </header>
  );
}
