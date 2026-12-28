import type {ReactNode} from 'react';

import {ACTION_LINK} from '@/components/core/action-link';

export const StepBody = ({children}: {children: ReactNode}) => (
  <div className='grid grid-cols-1 gap-3 text-ink-soft'>{children}</div>
);

export function InstallLink({href, label}: {href: string; label: string}) {
  return (
    <div className='flex'>
      <a href={href} className={ACTION_LINK}>
        {label}
      </a>
    </div>
  );
}
