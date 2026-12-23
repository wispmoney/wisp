import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';

import {MoneyWords} from '@/components/core/figure';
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
      <span className='@container min-w-0 break-words'>
        <span className={cn('text-body', endsInName ? 'line-clamp-3' : 'block')}>
          {endsInName ? title : <MoneyWords size='body'>{title}</MoneyWords>}
        </span>
        <span className='block text-body-small text-muted-foreground'>{detail}</span>
      </span>
      <Icon aria-hidden='true' className={cn('size-4', tone)} />
    </>
  );
}
