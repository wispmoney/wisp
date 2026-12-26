import {useCallback, useEffect, useRef, useState} from 'react';

import type {Failure} from '@/hooks/use-held-failure';

type Content = typeof import('../components/series-panel-content');

let loaded: Content | undefined;

const serverAnswers = () =>
  fetch(window.location.pathname, {method: 'HEAD', cache: 'no-store'}).then(
    ({ok}) => ok,
    () => false,
  );

async function reportUnlessUnreachable(error: unknown) {
  if (!(await serverAnswers())) return;
  const {reportCaughtError} = await import('@/utils/monitoring');
  reportCaughtError(error);
}

async function loadContent() {
  try {
    return (loaded ??= await import('../components/series-panel-content'));
  } catch (error) {
    void reportUnlessUnreachable(error);
    throw error;
  }
}

const reloadForDeployedFiles = () => window.location.reload();

export const preloadPanelContent = () => void loadContent().catch(() => undefined);

export function usePanelContent(open: boolean): {content?: Content; failure?: Failure} {
  const [content, setContent] = useState(loaded);
  const [error, setError] = useState<unknown>();
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = open;
    return () => {
      isOpen.current = false;
    };
  }, [open]);
  const load = useCallback(
    () =>
      loadContent().then(
        (next) => {
          setContent(next);
          return true;
        },
        (reason: unknown) => {
          setError(reason);
          return false;
        },
      ),
    [],
  );
  useEffect(() => {
    if (content) return;
    const start = () => void load();
    start();
    window.addEventListener('online', start);
    return () => window.removeEventListener('online', start);
  }, [content, load]);
  if (content) return {content};
  if (error === undefined) return {};
  const retry = async () => {
    if (await load()) return;
    if ((await serverAnswers()) && isOpen.current) reloadForDeployedFiles();
  };
  return {failure: {error, retry}};
}
