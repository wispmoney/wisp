import {useEffect, useEffectEvent} from 'react';

import {isHeldKey} from '@/utils/is-held-key';

export function useEscape(onEscape: (event: KeyboardEvent) => void) {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || isHeldKey(event) || event.defaultPrevented) return;
    onEscape(event);
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => press(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
