import {type CSSProperties, type ReactNode, useLayoutEffect, useState} from 'react';

export function GroupTop({below, children}: {below: HTMLElement | null; children: ReactNode}) {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!below) return;
    const measure = () =>
      setTop(
        Math.floor(below.getBoundingClientRect().height) +
          (parseFloat(getComputedStyle(below).top) || 0),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(below);
    return () => observer.disconnect();
  }, [below]);
  return (
    <div
      className='[--group-top:var(--toolbar-height)] short:[--group-top:0px]'
      style={{'--toolbar-height': `${below ? top : 0}px`} as CSSProperties}
    >
      {children}
    </div>
  );
}
