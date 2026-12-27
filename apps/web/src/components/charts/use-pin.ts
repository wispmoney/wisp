import {useBoxWidth} from './use-box-width';

const CLEAR_OF_PIN = 3;

export function usePin(centre: number, plot: number) {
  const {ref, width} = useBoxWidth();
  const at = Math.max(width / 2, Math.min(centre, plot - width / 2));
  const reach = width / 2 + CLEAR_OF_PIN;
  return {
    ref,
    at,
    covers: (label: {left: number; width: number}) =>
      label.left < at + reach && label.left + label.width > at - reach,
  };
}
