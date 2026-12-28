import {useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

export function useHistoryStepBack() {
  const router = useRouter();
  const stopWaiting = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWaiting.current?.(), []);

  const isSteppingBack = useCallback(() => stopWaiting.current !== null, []);
  const stepBackBefore = useCallback(
    (openedAt: number, onBack?: () => void) => {
      if (stopWaiting.current) return;
      const unsubscribe = router.subscribe('onResolved', () => {
        unsubscribe();
        stopWaiting.current = null;
        onBack?.();
      });
      stopWaiting.current = unsubscribe;
      router.history.go(openedAt - 1 - router.history.location.state.__TSR_index);
    },
    [router],
  );
  return {isSteppingBack, stepBackBefore};
}
