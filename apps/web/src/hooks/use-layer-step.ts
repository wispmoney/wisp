import {type RefObject, createContext, useContext, useEffect, useEffectEvent} from 'react';

import {isHeldKey} from '@/utils/is-held-key';

export const LayerStepContext = createContext<RefObject<(() => void) | null> | null>(null);

export function useLayerStep(onBack: () => void, busy = false) {
  const pressOutsideRef = useContext(LayerStepContext);
  const back = useEffectEvent(() => {
    if (!busy) onBack();
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      if (!isHeldKey(event)) back();
    };
    window.addEventListener('keydown', onKeyDown, true);
    if (pressOutsideRef) pressOutsideRef.current = () => back();
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (pressOutsideRef) pressOutsideRef.current = null;
    };
  }, [pressOutsideRef]);
}
