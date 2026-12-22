import {onlineManager} from '@tanstack/react-query';
import {useEffect, useSyncExternalStore} from 'react';

import {checkWispAnswers, completePendingLogout} from '@/utils/api';

onlineManager.setOnline(navigator.onLine);
const subscribe = (listener: () => void) => onlineManager.subscribe(listener);
const getSnapshot = () => onlineManager.isOnline();

export function useIsOnline() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

export function useConnection() {
  const isOnline = useIsOnline();
  useEffect(() => {
    if (isOnline) {
      void completePendingLogout().catch(() => {});
      return;
    }
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (checking || !navigator.onLine) return;
      checking = true;
      const answers = await checkWispAnswers(controller.signal);
      checking = false;
      if (answers && !controller.signal.aborted) onlineManager.setOnline(true);
    };
    const probe = () => void check();
    const timer = window.setInterval(probe, 10000);
    window.addEventListener('focus', probe);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', probe);
    };
  }, [isOnline]);
  return isOnline;
}
