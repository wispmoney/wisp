import {useRef, useState} from 'react';

import {lineFit} from './line-fit';
import {LineFitCopy} from './line-fit-copy';
import {useMeasured} from './use-measured';

export function useLineFit(words: string) {
  const line = useRef<HTMLSpanElement>(null);
  const [{fits, staysOnLine, scale}, setFit] = useState({
    fits: true,
    staysOnLine: true,
    scale: 1,
  });
  useMeasured(
    line,
    words,
    (element) => [...element.children],
    (element) => {
      const next = lineFit(element);
      if (next.fits !== fits || next.staysOnLine !== staysOnLine || next.scale !== scale)
        setFit(next);
    },
  );
  const copy = <LineFitCopy ref={line} words={words} />;
  return {fits, staysOnLine, scale, copy};
}
