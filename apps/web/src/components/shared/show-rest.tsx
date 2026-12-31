import type {RefObject} from 'react';
import {flushSync} from 'react-dom';

import {Button} from '@/components/core/button';
import {formatCount} from '@/utils/count';

export function ShowRest({
  count,
  list,
  onShow,
}: {
  count: number;
  list: RefObject<HTMLElement | null>;
  onShow: () => void;
}) {
  if (count === 0) return null;
  const show = () => {
    const shown = list.current!.children.length;
    flushSync(onShow);
    list.current!.children[shown]?.querySelector<HTMLElement>('a, button')?.focus();
  };
  return (
    <Button variant='text' className='self-start justify-self-start' onClick={show}>
      Show {formatCount(count)} more
    </Button>
  );
}
