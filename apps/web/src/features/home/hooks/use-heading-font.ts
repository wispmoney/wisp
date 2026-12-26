import {useEffect, useState} from 'react';

import {startFont} from '@/utils/start-font';

export function useHeadingFont(isNeeded = true) {
  const [isThere, setIsThere] = useState(false);
  useEffect(() => {
    if (isNeeded) void startFont('Newsreader Variable').then(() => setIsThere(true));
  }, [isNeeded]);
  return isThere;
}
