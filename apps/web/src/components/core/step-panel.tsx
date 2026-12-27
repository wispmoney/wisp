import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

export function StepPanel({
  icon,
  tone = 'action',
  title,
  detail,
  note,
  actions,
  over = false,
  failed = false,
  instead,
  ref,
  children,
}: {
  icon: ReactNode;
  tone?: 'action' | 'negative';
  title: string;
  detail?: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
  over?: boolean;
  failed?: boolean;
  instead?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  return (
    <div
      ref={ref}
      role={failed ? 'alert' : undefined}
      tabIndex={failed ? -1 : undefined}
      data-over={over || undefined}
      className='min-h-drop-area rounded-field border border-rule bg-surface/55 p-5 font-text outline-none data-over:border-action'
    >
      <div className='grid grid-cols-1 *:col-start-1 *:row-start-1 *:min-w-0'>
        <div className={cn(instead && 'invisible')}>
          <span
            aria-hidden
            className={cn(
              'mb-2.5 block [&_svg]:size-6 [&_svg]:icon-stroke',
              tone === 'negative' ? 'text-negative' : 'text-action',
            )}
          >
            {icon}
          </span>
          <h2 className='font-text text-nav-title text-balance wrap-anywhere text-ink'>{title}</h2>
          {detail && <div className='mt-1 text-copy wrap-anywhere text-ink-quiet'>{detail}</div>}
          {children && (
            <div className='mt-1 text-copy text-pretty wrap-anywhere text-ink-quiet'>
              {children}
            </div>
          )}
          {note && <p className='mt-1 text-detail text-ink-quiet tabular-nums'>{note}</p>}
        </div>
        {instead && <div className='text-copy wrap-anywhere text-ink-quiet'>{instead}</div>}
      </div>
      <div className='mt-4 flex flex-col items-center gap-1.25 text-balance *:text-center'>
        {actions}
      </div>
    </div>
  );
}
