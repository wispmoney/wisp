import {useRef, useState} from 'react';

import {useMeasured, widthOf} from './use-measured';

export function useLineFit(words: string) {
  const line = useRef<HTMLSpanElement>(null);
  const [{fits, scale}, setFit] = useState({fits: true, scale: 1});
  useMeasured(
    line,
    words,
    (element) => [...element.children],
    (element, [copy]) => {
      const room = widthOf(element) / widthOf(copy);
      const least = parseFloat(getComputedStyle(element).getPropertyValue('--title-least-scale'));
      const next = {
        fits: room >= 1,
        scale: room < 1 && room >= least ? Math.floor(room * 1000) / 1000 : 1,
      };
      if (next.fits !== fits || next.scale !== scale) setFit(next);
    },
  );
  const copy = (
    <span ref={line} aria-hidden className='invisible absolute inset-0 overflow-hidden'>
      <span
        data-title={words}
        className='absolute whitespace-nowrap after:content-[attr(data-title)]'
      />
    </span>
  );
  return {fits, scale, copy};
}
