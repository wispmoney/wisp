import type {BankTransactionReviewCounts} from '@wisp/contracts';
import {useEffect, useSyncExternalStore} from 'react';

import {useCurrentAccount} from '@/hooks/use-current-account';
import {writeStorage} from '@/utils/storage';

const DISMISSED_KEY_PREFIX = 'wisp-waiting-note-dismissed:';
const dismissedKey = (accountId: string) => DISMISSED_KEY_PREFIX + accountId;

writeStorage('local', 'wisp-waiting-note-dismissed', null);

type WaitingCounts = Pick<BankTransactionReviewCounts, 'waiting' | 'waitingUntil' | 'waitingLast'>;

const closedThisPageLoad = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(DISMISSED_KEY_PREFIX)) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function readClosedThrough(accountId: string | undefined): string | null {
  if (!accountId) return null;
  const closed = closedThisPageLoad.get(accountId) ?? null;
  try {
    return localStorage.getItem(dismissedKey(accountId)) ?? closed;
  } catch {
    return closed;
  }
}

function writeClosedThrough(accountId: string, value: string | null) {
  writeStorage('local', dismissedKey(accountId), value || null);
  if (value) closedThisPageLoad.set(accountId, value);
  else closedThisPageLoad.delete(accountId);
  listeners.forEach((listener) => listener());
}

const useAccountId = () => useCurrentAccount({skipFetch: true}).currentAccount?.id;

export function useDismissWaitingNote() {
  const accountId = useAccountId();
  return (waitingLast: string) => {
    if (accountId) writeClosedThrough(accountId, waitingLast);
  };
}

export function useWaitingNoteDismissed(counts: WaitingCounts | undefined) {
  const accountId = useAccountId();
  const closedThrough = useSyncExternalStore(subscribe, () => readClosedThrough(accountId));
  const dismissed =
    closedThrough !== null && counts?.waitingUntil != null && counts.waitingUntil <= closedThrough;
  useEffect(() => {
    if (!accountId || closedThrough === null || !counts) return;
    if (!counts.waitingUntil || counts.waitingUntil > closedThrough)
      writeClosedThrough(accountId, null);
    else if (counts.waitingLast && counts.waitingLast > closedThrough)
      writeClosedThrough(accountId, counts.waitingLast);
  }, [accountId, closedThrough, counts]);
  return dismissed;
}
