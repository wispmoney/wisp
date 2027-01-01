import {useRef} from 'react';

import {barLabels} from './bar-labels';
import {useRowPlaces} from './use-row-places';

export function useBarNames(bars: readonly {key: string; tick: string}[]) {
  const row = useRef<HTMLDivElement>(null);
  const {width, height, places} = useRowPlaces(
    row,
    bars.map(({tick}) => tick).join('|'),
    barLabels,
  );
  return {width, height, names: {row, width, places, bars}};
}
