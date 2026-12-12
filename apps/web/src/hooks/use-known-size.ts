import {useEffect, useState} from 'react';

import {readKnownSizes, saveKnownSize} from '@/utils/known-sizes';

/** A list's size: as loaded, until then as it last was on this device, undefined where it never loaded. */
export function useKnownSize(list: string, loaded: number | undefined) {
  const [last] = useState(() => {
    const size = readKnownSizes()[list];
    return typeof size === 'number' ? size : undefined;
  });
  useEffect(() => {
    if (loaded !== undefined) saveKnownSize(list, loaded);
  }, [list, loaded]);
  return loaded ?? last;
}
