import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function HomeStack({
  startsWithText = false,
  children,
}: {
  startsWithText?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-8', startsWithText && 'max-wide:pt-8')}>{children}</div>
  );
}
