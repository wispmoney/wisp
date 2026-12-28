import {useRef, useState} from 'react';

import {useMeasured, widthOf} from './use-measured';

export function lineFit(line: Element) {
  const room = widthOf(line) / widthOf(line.firstElementChild!);
  const least = parseFloat(getComputedStyle(line).getPropertyValue('--title-least-scale'));
  return {
    fits: room >= 1,
    scale: room < 1 && room >= least ? Math.floor(room * 1000) / 1000 : 1,
  };
}

export function useLineFit(words: string) {
  const line = useRef<HTMLSpanElement>(null);
  const [{fits, scale}, setFit] = useState({fits: true, scale: 1});
  useMeasured(
    line,
    words,
    (element) => [...element.children],
    (element) => {
      const next = lineFit(element);
      if (next.fits !== fits || next.scale !== scale) setFit(next);
    },
  );
  const copy = (
    <span
      ref={line}
      data-line-fit
      aria-hidden
      className='invisible absolute inset-0 overflow-hidden'
    >
      <span
        data-title={words}
        className='absolute whitespace-nowrap after:content-[attr(data-title)]'
      />
    </span>
  );
  return {fits, scale, copy};
}
