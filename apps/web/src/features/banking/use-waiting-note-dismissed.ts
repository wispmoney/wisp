import type {BankTransactionReviewCounts} from '@wisp/contracts';
import {useEffect, useSyncExternalStore} from 'react';

const DISMISSED_KEY = 'wisp-waiting-note-dismissed';

type WaitingCounts = Pick<BankTransactionReviewCounts, 'waiting' | 'waitingUntil' | 'waitingLast'>;

let closedHere: string | null = null;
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

/** The last waiting day the device knew of while the note was closed; null while it is open. */
function readClosedThrough(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY) ?? closedHere;
  } catch {
    return closedHere;
  }
}

function writeClosedThrough(value: string | null) {
  try {
    if (value) localStorage.setItem(DISMISSED_KEY, value);
    else localStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Without storage the choice lasts until the page reloads.
  }
  closedHere = value;
  listeners.forEach((listener) => listener());
}

/** Closes the waiting note on this device for the rows waiting through `waitingLast`. */
export function dismissWaitingNote(waitingLast: string) {
  writeClosedThrough(waitingLast);
}

/**
 * Whether the waiting note is closed on this device. It stays closed while rows it knew of wait, and rows that start
 * waiting meanwhile join them. Once every row it knew of is categorized, the rows that still wait show it again.
 */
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
