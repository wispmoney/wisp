import type {ReactNode} from 'react';

import {StaticFold} from '@/components/core/fold';

export const Question = ({asked, children}: {asked: string; children: ReactNode}) => (
  <StaticFold title={<span className='text-site-row text-ink'>{asked}</span>}>
    <div className='pr-8 pb-5 text-site-reading text-pretty text-ink-soft'>{children}</div>
  </StaticFold>
);
