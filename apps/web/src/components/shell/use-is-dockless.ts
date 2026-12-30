import {useMatch} from '@tanstack/react-router';
import {useLayoutEffect} from 'react';

import {marksDockless} from '@/components/core/page-marks';
import {useWide} from '@/components/core/use-wide';

export function useIsDockless() {
  const wide = useWide();
  const isSettings = useMatch({from: '/settings', shouldThrow: false}) !== undefined;
  const isDockless = isSettings && !wide;
  useLayoutEffect(() => (isDockless ? marksDockless() : undefined), [isDockless]);
  return isDockless;
}
