import {useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';

export const Y_GAP = 6;
export const Y_PLACEHOLDER = 34;
export const Y_TICK = 'numeric text-caption';
export const X_TICK = 'text-caption';

export function useLabelWidth(labels: string[], type = Y_TICK) {
  const ref = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(Y_PLACEHOLDER - Y_GAP);
  const key = labels.join('|');
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.ceil(element.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [key]);
  const measurer = (
    <span
      ref={ref}
      aria-hidden='true'
      className={cn(
        type,
        'pointer-events-none invisible absolute top-0 left-0 flex w-max flex-col',
      )}
    >
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </span>
  );
  return {width, measurer};
}
