import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

export function HomeStack({
  startsWithText = false,
  ref,
  children,
}: {
  startsWithText?: boolean;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div ref={ref} className={cn('flex flex-col gap-8', startsWithText && 'max-wide:pt-8')}>
      {children}
    </div>
  );
}
