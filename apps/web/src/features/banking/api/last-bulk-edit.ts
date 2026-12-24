import {type QueryClient, useQueryClient} from '@tanstack/react-query';
import {useSyncExternalStore} from 'react';

import type {UndoReference} from './undo-reference';

export type UndoableBulkEdit = UndoReference & {
  refresh: () => Promise<unknown>;
};

type Kept = {edit: UndoableBulkEdit; release: () => void; closeOffer?: () => void};

function createKeeper() {
  let kept: Kept | null = null;
  const listeners = new Set<() => void>();
  const change = (next: Kept | null) => {
    const before = kept;
    kept = next;
    before?.release();
    before?.closeOffer?.();
    for (const listener of listeners) listener();
  };
  return {
    current: () => kept?.edit ?? null,
    keep: (edit: UndoableBulkEdit, session: AbortSignal) => {
      const forget = () => change(null);
      const forgetIfPast = () => {
        if (Date.now() >= edit.deadline) forget();
      };
      const timer = window.setTimeout(forget, edit.deadline - Date.now());
      document.addEventListener('visibilitychange', forgetIfPast);
      session.addEventListener('abort', forget);
      change({
        edit,
        release: () => {
          window.clearTimeout(timer);
          document.removeEventListener('visibilitychange', forgetIfPast);
          session.removeEventListener('abort', forget);
        },
      });
    },
    offer: (edit: UndoableBulkEdit, raise: () => () => void) => {
      const offered = kept?.edit === edit ? kept : null;
      offered?.closeOffer?.();
      const close = raise();
      if (offered) offered.closeOffer = close;
    },
    forget: () => {
      if (kept) change(null);
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const keepers = new WeakMap<QueryClient, ReturnType<typeof createKeeper>>();

function keeperOf(queryClient: QueryClient) {
  const keeper = keepers.get(queryClient) ?? createKeeper();
  keepers.set(queryClient, keeper);
  return keeper;
}

export const keepLastBulkEdit = (
  queryClient: QueryClient,
  edit: UndoableBulkEdit,
  session: AbortSignal,
) => keeperOf(queryClient).keep(edit, session);

export const lastBulkEdit = (queryClient: QueryClient) => keeperOf(queryClient).current();

export const offerLastBulkUndo = (
  queryClient: QueryClient,
  edit: UndoableBulkEdit,
  raise: () => () => void,
) => keeperOf(queryClient).offer(edit, raise);

export const forgetLastBulkEdit = (queryClient: QueryClient) => keeperOf(queryClient).forget();

export function useLastBulkEdit() {
  const keeper = keeperOf(useQueryClient());
  return useSyncExternalStore(keeper.subscribe, keeper.current, keeper.current);
}
