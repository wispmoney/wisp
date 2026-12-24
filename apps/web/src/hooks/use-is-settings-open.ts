import {useLocation} from '@tanstack/react-router';

export function useIsSettingsOpen() {
  return useLocation({
    select: ({search}: {search: {settings?: unknown}}) => search.settings !== undefined,
  });
}
