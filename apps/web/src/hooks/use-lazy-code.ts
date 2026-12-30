import {isModuleNotFoundError} from '@tanstack/router-core';
import {useCallback, useEffect, useRef, useSyncExternalStore} from 'react';

import {readStorage, writeStorage} from '@/utils/storage';

import type {Failure} from './use-held-failure';

type Loaded<Code> = {content?: Code; error?: unknown};

export type LazyCode<Code> = {
  now: () => Loaded<Code>;
  subscribe: (listener: () => void) => () => void;
  load: () => Promise<Code | undefined>;
};

const serverAnswers = () =>
  fetch(window.location.pathname, {method: 'HEAD', cache: 'no-store'}).then(
    ({ok}) => ok,
    () => false,
  );

async function reportUnlessUnreachable(error: unknown) {
  if (!(await serverAnswers())) return false;
  const {reportCaughtError} = await import('@/utils/monitoring');
  reportCaughtError(error);
  return true;
}

export function lazyCode<Code>(importCode: () => Promise<Code>): LazyCode<Code> {
  let state: Loaded<Code> = {};
  let loading: Promise<Code | undefined> | undefined;
  let isReported = false;
  const listeners = new Set<() => void>();
  const show = (next: Loaded<Code>) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const start = async () => {
    try {
      const content = await importCode();
      show({content});
      return content;
    } catch (error) {
      show({error});
      if (!isReported)
        void reportUnlessUnreachable(error).then(
          (reported) => (isReported ||= reported),
          () => undefined,
        );
      return undefined;
    } finally {
      loading = undefined;
    }
  };
  return {
    now: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: () => (state.content ? Promise.resolve(state.content) : (loading ??= start())),
  };
}

const reloadMark = (error: unknown) => `tanstack_router_reload:${(error as Error).message}`;

let reloadCheck: Promise<void> | undefined;
const asking: (() => boolean)[] = [];

export function reloadIfServerAnswers(
  error: unknown,
  isWanted: () => boolean,
  {isPress = false} = {},
) {
  asking.push(() => isWanted() && (writeStorage('session', reloadMark(error), '1') || isPress));
  return (reloadCheck ??= serverAnswers().then((answers) => {
    const wanting = asking.splice(0).filter((mayReload) => answers && mayReload());
    if (wanting.length > 0) window.location.reload();
    else reloadCheck = undefined;
  }));
}

export function useLazyCode<Code>(
  code: LazyCode<Code>,
  isNeeded: boolean,
  {reloadsItself = false, waitsUntilNeeded = false} = {},
): {content?: Code; failure?: Failure} {
  const {content, error} = useSyncExternalStore(code.subscribe, code.now);
  const needed = useRef(false);
  useEffect(() => {
    needed.current = isNeeded;
    return () => {
      needed.current = false;
    };
  }, [isNeeded]);
  const isLoaded = content !== undefined;
  useEffect(() => {
    if (isLoaded || (waitsUntilNeeded && !isNeeded)) return;
    const start = () => void code.load();
    start();
    window.addEventListener('online', start);
    return () => window.removeEventListener('online', start);
  }, [code, isLoaded, isNeeded, waitsUntilNeeded]);
  useEffect(() => {
    if (!reloadsItself || !isNeeded || !isModuleNotFoundError(error)) return;
    if (readStorage('session', reloadMark(error), '1') === null)
      void reloadIfServerAnswers(error, () => !code.now().content);
  }, [reloadsItself, isNeeded, error, code]);
  const retry = useCallback(async () => {
    if (await code.load()) return;
    await reloadIfServerAnswers(code.now().error, () => needed.current && !code.now().content, {
      isPress: true,
    });
  }, [code]);
  if (content !== undefined) return {content};
  return error === undefined ? {} : {failure: {error, retry}};
}
