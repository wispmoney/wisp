import {type CSSProperties, type ReactNode, useEffect, useState} from 'react';

export function GroupTop({below, children}: {below: HTMLElement | null; children: ReactNode}) {
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!below) return;
    const observer = new ResizeObserver(() =>
      setTop(
        Math.floor(below.getBoundingClientRect().height) +
          (parseFloat(getComputedStyle(below).top) || 0),
      ),
    );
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
