import {pairsOf} from '@/utils/pairs-of';

export type Box = {left: number; right: number; top: number; bottom: number};

const CLEAR = 4;

const areApart = (one: Box, other: Box) =>
  one.right + CLEAR <= other.left ||
  other.right + CLEAR <= one.left ||
  one.bottom + CLEAR <= other.top ||
  other.bottom + CLEAR <= one.top;

export const isClearOf = (box: Box, others: readonly Box[]) =>
  others.every((other) => areApart(box, other));

export function endLabelBox({
  plot,
  label,
  end,
  ticks,
  heightsOver,
  marker,
}: {
  plot: {width: number};
  label: {width: number; height: number};
  end: number;
  ticks: readonly number[];
  heightsOver: (from: number, to: number) => number[][];
  marker: readonly Box[];
}): Box | undefined {
  const {width: right} = plot;
  const left = right - label.width;
  if (left < 0) return undefined;
  const lines = heightsOver(left - CLEAR, right)
    .filter((heights) => heights.length > 0)
    .map((heights): Box => ({
      left,
      right,
      top: Math.min(...heights),
      bottom: Math.max(...heights),
    }));
  const rules = [-CLEAR, ...[...ticks].sort((a, b) => a - b)];
  const places = pairsOf(rules).flatMap(({before, item}) => {
    const highest = before + CLEAR;
    const spare = item - CLEAR - label.height - highest;
    return spare < 0
      ? []
      : Array.from({length: Math.floor(spare) + 1}, (_, down): Box => {
          const top = highest + down;
          return {left, right, top, bottom: top + label.height};
        });
  });
  const away = ({top, bottom}: Box) => Math.abs((top + bottom) / 2 - end);
  return places
    .filter((place) => isClearOf(place, [...lines, ...marker]))
    .sort((a, b) => away(a) - away(b))[0];
}
