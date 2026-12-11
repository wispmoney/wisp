import {useEffect, useLayoutEffect, useRef} from 'react';

/** Reports the point the readout would show, and null once none is: on change, and when the readout goes. */
export function Scrub({
  index,
  onScrub,
}: {
  index: number | null;
  onScrub: (index: number | null) => void;
}) {
  const report = useRef(onScrub);
  useLayoutEffect(() => {
    report.current = onScrub;
  });
  useEffect(() => report.current(index), [index]);
  useEffect(() => () => report.current(null), []);
  return null;
}
