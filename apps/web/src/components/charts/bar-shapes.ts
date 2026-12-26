export type BarPlace = {left: number; width: number};

export const SHARE_OF_SLOT = 0.72;
export const WIDEST = 40;
const CORNER = 3;
export const BAR_EDGE = 1.5;
const SMALLEST = 2;

export function barPlaces(plot: number, count: number, perSlot: number): BarPlace[][] {
  const slot = plot / Math.max(1, count);
  const gap = slot < 16 ? 1 : 2;
  const width = (Math.min(slot * SHARE_OF_SLOT, WIDEST) - gap * (perSlot - 1)) / perSlot;
  const whole = width * perSlot + gap * (perSlot - 1);
  return Array.from({length: count}, (_, index) =>
    Array.from({length: perSlot}, (_, i) => ({
      left: slot * (index + 0.5) - whole / 2 + i * (width + gap),
      width,
    })),
  );
}

export function barPath({left, width}: BarPlace, base: number, end: number, edge: number) {
  if (width <= 0 || base === end) return '';
  const away = end < base ? -1 : 1;
  const inset = Math.min(edge, width / 2) / 2;
  const long = Math.max(SMALLEST, Math.abs(end - base)) - inset;
  const [from, to] = [left + inset, left + width - inset];
  const corner = Math.min(CORNER, (to - from) / 2, long);
  const tip = base + away * long;
  const shoulder = tip - away * corner;
  return `M${from} ${base} V${shoulder} Q${from} ${tip} ${from + corner} ${tip} H${to - corner} Q${to} ${tip} ${to} ${shoulder} V${base} Z`;
}
