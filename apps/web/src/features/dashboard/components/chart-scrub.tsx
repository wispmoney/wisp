import {useEffect, useLayoutEffect, useRef} from 'react';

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
