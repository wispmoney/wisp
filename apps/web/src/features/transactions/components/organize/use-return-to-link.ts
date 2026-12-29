import {type RefObject, useEffect, useEffectEvent} from 'react';

import {afterFirstFocus} from '@/components/core/after-first-focus';

import {useOrganizeForm} from './organize-form';

export function useReturnToLink(step: RefObject<HTMLElement | null>) {
  const {returnedTo} = useOrganizeForm();
  const returned = useEffectEvent(returnedTo);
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
