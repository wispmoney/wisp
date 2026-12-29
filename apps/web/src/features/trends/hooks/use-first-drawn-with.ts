import {useState} from 'react';

export function useFirstDrawnWith(reading: string, isDrawn: boolean, isIn: boolean) {
  const [first, setFirst] = useState<{reading: string; hadIt: boolean}>();
  const now = isDrawn && first?.reading !== reading ? {reading, hadIt: isIn} : first;
  if (now !== first) setFirst(now);
  return now?.reading === reading && now.hadIt;
}
