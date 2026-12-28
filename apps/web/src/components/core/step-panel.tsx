import {LoaderCircle} from 'lucide-react';
import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

export function StepPanel({
  icon,
  tone = 'action',
  title,
  detail,
  actions,
  over = false,
  failed = false,
  waiting,
  ref,
  children,
}: {
  icon: ReactNode;
  tone?: 'action' | 'negative';
  title: string;
  detail?: ReactNode;
  actions: ReactNode;
  over?: boolean;
  failed?: boolean;
  waiting?: {title: string; detail: ReactNode};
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
        <div className={cn(waiting && 'invisible')}>
          <span
            aria-hidden
            className={cn(
              'mb-2.5 block [&_svg]:size-6 [&_svg]:icon-stroke',
              tone === 'negative' ? 'text-negative' : 'text-action',
            )}
          >
            {icon}
          </span>
          <h2
            className={cn(
              'font-text text-nav-title text-balance wrap-anywhere',
              tone === 'negative' ? 'text-negative' : 'text-ink',
            )}
          >
            {title}
          </h2>
          {detail && <div className='mt-1 text-copy wrap-anywhere text-ink-quiet'>{detail}</div>}
          {children && (
            <div className='mt-1 text-copy text-balance wrap-anywhere text-ink-quiet'>
              {children}
            </div>
          )}
        </div>
        {waiting && (
          <div className='text-copy wrap-anywhere text-ink-quiet'>
            <LoaderCircle
              aria-hidden
              className='mb-2.5 size-6 icon-stroke text-action motion-safe:animate-spin'
            />
            <p className='text-nav-title text-ink'>{waiting.title}</p>
            <div className='mt-1'>{waiting.detail}</div>
          </div>
        )}
      </div>
      <div className='mt-4 flex flex-col items-center gap-1.25 text-balance *:text-center'>
        {actions}
      </div>
    </div>
  );
}
