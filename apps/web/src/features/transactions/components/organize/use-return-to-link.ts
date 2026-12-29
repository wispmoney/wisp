import {type RefObject, useEffect, useEffectEvent} from 'react';

import {afterFirstFocus} from '@/components/core/after-first-focus';
import {scrollerOf} from '@/utils/scroller-of';

import {useOrganizeForm} from './organize-form';

function isInItsScroller(link: HTMLElement) {
  const room = scrollerOf(link)!.getBoundingClientRect();
  const {top, bottom} = link.getBoundingClientRect();
  return top >= room.top - 1 && bottom <= room.bottom + 1;
}

export function useReturnToLink(step: RefObject<HTMLElement | null>) {
  const {returnedTo} = useOrganizeForm();
  const returned = useEffectEvent(returnedTo);
  useEffect(() => {
    const left = returned();
    if (!left) return;
    return afterFirstFocus(step.current!, () => {
      const link = step.current!.querySelector<HTMLElement>(`[data-opens="${left.link}"]`);
      if (!link) return;
      link.focus({preventScroll: true});
      if (!isInItsScroller(link)) link.scrollIntoView({block: 'nearest'});
    });
  }, [step]);
}
