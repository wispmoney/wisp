import {useSyncExternalStore} from 'react';

import {
  getInstallPrompt,
  getInstalledHere,
  isStandalone,
  subscribeInstallPrompt,
} from '@/utils/installed-app';

import {installGuide} from './utils/install-guide';

export type InstallWay = 'installed' | 'steps' | 'prompt' | 'none';

export const offersInstall = (way: InstallWay) => way === 'steps' || way === 'prompt';

export function useInstallWay(): InstallWay {
  const prompt = useSyncExternalStore(subscribeInstallPrompt, getInstallPrompt);
  const installedHere = useSyncExternalStore(subscribeInstallPrompt, getInstalledHere);
  if (installedHere || isStandalone()) return 'installed';
  const guide = installGuide();
  if (prompt && !guide?.elsewhere) return 'prompt';
  return guide ? 'steps' : 'none';
}

export function useOffersHomeScreen(phone: boolean) {
  const way = useInstallWay();
  return phone && offersInstall(way);
}
