import type {ReactNode} from 'react';

import {HoldRoom} from '@/components/core/hold-room';

export const TotalLabel = ({children}: {children: ReactNode}) => (
  <h2 data-stands className='flex min-h-link items-center font-text text-delta text-ink-quiet'>
    <HoldRoom as='text' room={['Total balance on 28 Sep 2025']}>
      {children}
    </HoldRoom>
  </h2>
);
