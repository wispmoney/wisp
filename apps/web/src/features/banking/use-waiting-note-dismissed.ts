import {useEffect, useSyncExternalStore} from 'react';

const DISMISSED_KEY = 'wisp-waiting-note-dismissed';

let dismissedHere = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab's change arrives as a storage event.
  const onStorage = (event: StorageEvent) => {
    if (event.key === DISMISSED_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

const getDismissed = () => dismissedHere || readDismissed();

function writeDismissed(value: boolean) {
  try {
    if (value) localStorage.setItem(DISMISSED_KEY, '1');
    else localStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Without storage the choice lasts until the page reloads.
  }
  dismissedHere = value;
  notify();
}

/**
 * Whether the waiting note is closed on this device. It stays closed while rows wait; once none wait, the next rows
 * that wait show it again.
 */
export function useWaitingNoteDismissed(waiting: number | undefined) {
  const dismissed = useSyncExternalStore(subscribe, getDismissed);
  useEffect(() => {
    if (waiting === 0 && getDismissed()) writeDismissed(false);
  }, [waiting]);
  return {dismissed, dismiss: () => writeDismissed(true)};
}
