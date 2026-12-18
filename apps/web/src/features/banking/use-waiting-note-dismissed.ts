import type {BankTransactionReviewCounts} from '@wisp/contracts';
import {useEffect, useSyncExternalStore} from 'react';

const DISMISSED_KEY = 'wisp-waiting-note-dismissed';

type WaitingCounts = Pick<BankTransactionReviewCounts, 'waiting' | 'waitingUntil' | 'waitingLast'>;

let closedThisPageLoad: string | null = null;
const listeners = new Set<() => void>();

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

function readClosedThrough(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY) ?? closedThisPageLoad;
  } catch {
    return closedThisPageLoad;
  }
}

function tryWriteLocalStorage(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    return;
  }
}

function writeClosedThrough(value: string | null) {
  tryWriteLocalStorage(DISMISSED_KEY, value);
  closedThisPageLoad = value;
  listeners.forEach((listener) => listener());
}

export function dismissWaitingNote(waitingLast: string) {
  writeClosedThrough(waitingLast);
}

export function useWaitingNoteDismissed(counts: WaitingCounts | undefined) {
  const closedThrough = useSyncExternalStore(subscribe, readClosedThrough);
  const dismissed =
    closedThrough !== null && counts?.waitingUntil != null && counts.waitingUntil <= closedThrough;
  useEffect(() => {
    if (closedThrough === null || !counts) return;
    if (!counts.waitingUntil || counts.waitingUntil > closedThrough) writeClosedThrough(null);
    else if (counts.waitingLast && counts.waitingLast > closedThrough)
      writeClosedThrough(counts.waitingLast);
  }, [closedThrough, counts]);
  return dismissed;
}
