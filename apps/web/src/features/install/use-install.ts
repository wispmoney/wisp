import {useSyncExternalStore} from 'react';

import {
  getInstallPrompt,
  getInstalledHere,
  isAppleMobile,
  isStandalone,
  subscribeInstallPrompt,
} from '@/utils/installed-app';
import {writeStorage} from '@/utils/storage';

export type InstallWay = 'installed' | 'steps' | 'prompt' | 'none';

export function useInstallWay(): InstallWay {
  const prompt = useSyncExternalStore(subscribeInstallPrompt, getInstallPrompt);
  const installedHere = useSyncExternalStore(subscribeInstallPrompt, getInstalledHere);
  if (installedHere || isStandalone()) return 'installed';
  if (isAppleMobile()) return 'steps';
  return prompt ? 'prompt' : 'none';
}

const DISMISSED_KEY = 'wisp-install-card-dismissed';

function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

let dismissedHere = false;
const dismissListeners = new Set<() => void>();
const subscribeDismissed = (listener: () => void) => {
  dismissListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === DISMISSED_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    dismissListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};
const getDismissed = () => dismissedHere || readDismissed();

function dismiss() {
  writeStorage('local', DISMISSED_KEY, '1');
  dismissedHere = true;
  dismissListeners.forEach((listener) => listener());
}

export function useInstallCardDismissed() {
  return {dismissed: useSyncExternalStore(subscribeDismissed, getDismissed), dismiss};
}

export function useInstallCard(phone: boolean) {
  const way = useInstallWay();
  const {dismissed} = useInstallCardDismissed();
  return phone && !dismissed && (way === 'steps' || way === 'prompt');
}
