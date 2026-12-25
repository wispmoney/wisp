import type {RecurringSeries} from '@wisp/contracts';
import {useEffect, useState} from 'react';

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
  asked: string | undefined;
  onMoved: (key: string | undefined) => void;
}): {id: string; series: RecurringSeries} | null {
  const [shown, setShown] = useState<Shown | null>(null);
  const opened = all.find(({key}) => key === asked);
  const relinked =
    asked && !opened && shown
      ? (all.find(({key}) => key === shown.series.key) ??
        relinkedSeries(shown.series, all, shown.known))
      : null;
  const series = opened ?? relinked;
  const id = relinked && shown ? shown.id : series?.key;
  if (series && series !== shown?.series)
    setShown({id: id!, series, known: new Set(all.map(({key}) => key))});
  const key = series?.key;
  useEffect(() => {
    if (settled && asked && asked !== key) onMoved(key);
  }, [settled, asked, key, onMoved]);
  return series ? {id: shown?.id ?? series.key, series} : null;
}
