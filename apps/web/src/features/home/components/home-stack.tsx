import type {ReactNode} from 'react';

import {MessagePlace} from '@/components/shared/message-place';
import {cn} from '@/utils/cn';

export function HomeStack({
  sweeps = false,
  waitsForMessage = false,
  children,
}: {
  sweeps?: boolean;
  waitsForMessage?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-sweeps={sweeps || undefined}
      className={cn('flex flex-col gap-8', waitsForMessage && 'only-bones')}
    >
      {children}
    </div>
  );
}

export const HomeMessage = ({children}: {children: ReactNode}) => (
  <MessagePlace className='pb-8 max-wide:pt-8'>{children}</MessagePlace>
);
