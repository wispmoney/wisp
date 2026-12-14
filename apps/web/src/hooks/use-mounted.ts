import {useEffect, useRef} from 'react';

/** Whether the form that ran a request is still open, so its failure shows there or, once it closed, as a toast. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
