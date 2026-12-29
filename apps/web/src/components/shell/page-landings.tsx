import {useRouterState} from '@tanstack/react-router';
import {useEffect} from 'react';

import {tellPageLanded} from '@/utils/page-changes';
import {entryKey} from '@/utils/page-scroller';

export function PageLandings() {
  const landed = useRouterState({
    select: ({resolvedLocation}) => resolvedLocation && entryKey(resolvedLocation),
  });
  useEffect(tellPageLanded, [landed]);
  return null;
}
