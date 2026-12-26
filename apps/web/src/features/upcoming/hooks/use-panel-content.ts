import {useCallback, useEffect, useState} from 'react';

import type {Failure} from '@/hooks/use-held-failure';

type Content = typeof import('../components/series-panel-content');

let loaded: Content | undefined;

const loadContent = async () => (loaded ??= await import('../components/series-panel-content'));

const reloadForDeployedFiles = () => window.location.reload();

export const preloadPanelContent = () => void loadContent().catch(() => undefined);

export function usePanelContent(): {content?: Content; failure?: Failure} {
  const [content, setContent] = useState(loaded);
  const [error, setError] = useState<unknown>();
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
    if (!(await load()) && navigator.onLine) reloadForDeployedFiles();
  };
  return {failure: {error, retry}};
}
