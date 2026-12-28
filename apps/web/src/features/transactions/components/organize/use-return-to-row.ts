import {type RefObject, useEffect, useEffectEvent, useLayoutEffect} from 'react';

import {afterFirstFocus} from '@/components/core/after-first-focus';
import {scrollerOf} from '@/utils/scroller-of';

import {useOrganizeForm} from './organize-form';

export function useReturnToRow(list: RefObject<HTMLElement | null>, isLoaded: boolean) {
  const {returnedTo} = useOrganizeForm();
  const returned = useEffectEvent(returnedTo);
  useLayoutEffect(() => {
    const left = returned();
    if (left && isLoaded) scrollerOf(list.current!)!.scrollTop = left.top;
  }, [isLoaded, list]);
  useEffect(() => {
    const left = returned();
    if (!left || !isLoaded) return;
    return afterFirstFocus(list.current!, () =>
      list
        .current!.querySelector<HTMLElement>(`[data-opens="${left.row}"]`)
        ?.focus({preventScroll: true}),
    );
  }, [isLoaded, list]);
}
