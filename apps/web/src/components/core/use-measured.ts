import {type RefObject, useEffectEvent, useLayoutEffect} from 'react';

export const widthOf = (element: Element) => element.getBoundingClientRect().width;
export const heightOf = (element: Element) => element.getBoundingClientRect().height;

export function useMeasured<E extends Element, Parts extends readonly Element[]>(
  ref: RefObject<E | null>,
  key: string | null,
  partsOf: (element: E) => readonly [...Parts],
  measure: (element: E, parts: readonly [...Parts]) => void,
) {
  const partsNow = useEffectEvent(partsOf);
  const measureNow = useEffectEvent(measure);
  useLayoutEffect(() => {
    const element = ref.current;
    if (key === null || !element) return;
    const parts = partsNow(element);
    const run = () => measureNow(element, parts);
    run();
    const observer = new ResizeObserver(run);
    for (const watched of [element, ...parts]) observer.observe(watched);
    return () => observer.disconnect();
  }, [ref, key]);
}
