import {type RefObject, useEffect, useEffectEvent, useLayoutEffect} from 'react';

import {afterFirstFocus} from '@/components/core/after-first-focus';
import {scrollerOf} from '@/utils/scroller-of';

import {useOrganizeForm} from './organize-form';

export function useReturnToLink(step: RefObject<HTMLElement | null>) {
  const {returnedTo} = useOrganizeForm();
  const returned = useEffectEvent(returnedTo);
  useLayoutEffect(() => {
    const left = returned();
    if (left) scrollerOf(step.current!)!.scrollTop = left.top;
  }, [step]);
  useEffect(() => {
    const left = returned();
    if (!left) return;
    return afterFirstFocus(step.current!, () =>
      step
        .current!.querySelector<HTMLElement>(`[data-opens="${left.link}"]`)
        ?.focus({preventScroll: true}),
    );
  }, [step]);
}
