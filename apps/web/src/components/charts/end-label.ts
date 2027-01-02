export type Box = {left: number; right: number; top: number; bottom: number};

const CLEAR = 4;
const STEP = 4;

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
  comparedOver,
  othersOver,
  marker,
}: {
  plot: {width: number};
  label: {width: number; height: number};
  end: number;
  ticks: readonly number[];
  comparedOver: (from: number, to: number) => number[];
  othersOver: (from: number, to: number) => number[][];
  marker: readonly Box[];
}): Box | undefined {
  const isInBandOfEnd = ({top, bottom}: Box) =>
    top >= 0 &&
    bottom <= Math.max(...ticks) &&
    ticks.every(
      (tick) =>
        (tick <= top - CLEAR || tick >= bottom + CLEAR) &&
        (tick <= Math.min(top, end) || tick >= Math.max(bottom, end)),
    );

  const placesFrom = (left: number) => {
    const right = left + label.width;
    const along = comparedOver(left - CLEAR, right + CLEAR);
    const [highest, lowest] = [Math.min(...along), Math.max(...along)];
    const facingEnd = along[along.length - 1];
    if (facingEnd === undefined) return [];
    const lines = othersOver(left - CLEAR, right + CLEAR)
      .filter((heights) => heights.length > 0)
      .map((heights): Box => ({
        left,
        right,
        top: Math.min(...heights),
        bottom: Math.max(...heights),
      }));
    return [highest - CLEAR - label.height, lowest + CLEAR]
      .map((top): Box => ({left, right, top, bottom: top + label.height}))
      .filter(
        (place) =>
          Math.max(place.top - facingEnd, facingEnd - place.bottom) <= CLEAR + label.height &&
          isInBandOfEnd(place) &&
          isClearOf(place, [...lines, ...marker]),
      );
  };

  const atTheEnd = plot.width - label.width;
  const furthest = Math.max(0, atTheEnd - label.width);
  for (let left = atTheEnd; left >= furthest; left -= STEP) {
    const [place] = placesFrom(left);
    if (place) return place;
  }
  return undefined;
}
