import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

/** What a row in a three-column grid says when its title is a sentence: the tile, two lines that wrap, and a mark. */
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
  /** The mark's text colour. */
  tone: string;
  /** A long name may be cut at the end of a title; the figure another title ends in may not. */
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
