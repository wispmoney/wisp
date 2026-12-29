import {useEffect, useRef, useState} from 'react';

export function useOutOfSight<Watched extends HTMLElement>() {
  const ref = useRef<Watched>(null);
  const [isOut, setIsOut] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) =>
      setIsOut(!entries[entries.length - 1]?.isIntersecting),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return {ref, isOut};
}
