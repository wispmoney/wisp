import type {RecurringSeries} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {relinkedSeries} from '../utils/relinked-series';

type Shown = {id: string; series: RecurringSeries; known: ReadonlySet<string>};

export function useOpenSeries({
  all,
  settled,
  asked,
  onMoved,
}: {
  all: RecurringSeries[];
  settled: boolean;
  asked: string;
  onMoved: (key: string | undefined) => void;
}): {id: string; series: RecurringSeries} | null {
  const [shown, setShown] = useState<Shown | null>(null);
  const opened = all.find(({key}) => key === asked);
  const series =
    opened ??
    (shown &&
      (all.find(({key}) => key === shown.series.key) ??
        relinkedSeries(shown.series, all, shown.known)));
  const id = shown?.id ?? series?.key;
  if (series && series !== shown?.series)
    setShown({id: id!, series, known: new Set(all.map(({key}) => key))});
  const key = series?.key;
  const tellMoved = useEffectEvent(onMoved);
  useEffect(() => {
    if (settled && asked !== key) tellMoved(key);
  }, [settled, asked, key]);
  return series ? {id: id!, series} : null;
}
