import {useEffect, useEffectEvent, useRef, useState} from 'react';

import {isPartlyInView, keepInPlace} from '@/utils/page-scroller';

const READ = 'main section[data-read]';

function sectionAtMiddle() {
  const middle = window.innerHeight / 2;
  return [...document.querySelectorAll<HTMLElement>(READ)].find(
    (section) => section.getBoundingClientRect().bottom > middle,
  );
}

export function useInPlace<T>(next: T, change: string): T {
  const [shown, setShown] = useState({value: next, change});
  const retried = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onClick = ({target}: MouseEvent) => {
      const retry = (target as Element).closest('[data-retry]');
      if (retry) retried.current = retry.closest<HTMLElement>(READ);
    };
    window.addEventListener('click', onClick, {capture: true});
    return () => window.removeEventListener('click', onClick, {capture: true});
  }, []);

  const show = useEffectEvent(() => {
    const retry = retried.current;
    const read = retry?.isConnected && isPartlyInView(retry) ? retry : sectionAtMiddle();
    if (read) keepInPlace(read);
    retried.current = null;
    setShown({value: next, change});
  });
  useEffect(() => {
    const frame = requestAnimationFrame(show);
    return () => cancelAnimationFrame(frame);
  }, [change]);
  return shown.change === change ? next : shown.value;
}
