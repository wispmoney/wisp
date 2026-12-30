import {useRouterState} from '@tanstack/react-router';
import {useEffect} from 'react';

import {tellPageLanded} from '@/utils/page-changes';

export function PageLandings() {
  const landed = useRouterState({select: ({resolvedLocation}) => resolvedLocation});
  useEffect(tellPageLanded, [landed]);
  return null;
}
