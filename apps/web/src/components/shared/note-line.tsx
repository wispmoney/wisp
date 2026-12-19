import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function NoteLine({
  tile,
  title,
  detail,
  icon: Icon,
  tone,
  endsInName = false,
}: {
  tile: ReactNode;
  title: string;
  detail: ReactNode;
  icon: LucideIcon;
  tone: string;
  endsInName?: boolean;
}) {
  return (
    <>
      {tile}
      <span className='min-w-0 break-words'>
        <span className={cn('text-body', endsInName ? 'line-clamp-3' : 'block')}>{title}</span>
        <span className='block text-body-small text-muted-foreground'>{detail}</span>
      </span>
      <Icon aria-hidden='true' className={cn('size-4', tone)} />
    </>
  );
}
