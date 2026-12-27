import {type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

type Pointing = {
  count: number;
  indexUnder: (area: HTMLElement, clientX: number) => number;
  onPoint: (index: number | null) => void;
};

export function usePointing({count, indexUnder, onPoint}: Pointing) {
  const latest = useRef({indexUnder, onPoint});
  useLayoutEffect(() => {
    latest.current = {indexUnder, onPoint};
  });
  const frame = useRef(0);
  const mouse = useRef({x: NaN, y: NaN});
  const [isPointing, setIsPointing] = useState(false);

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    setIsPointing(false);
    latest.current.onPoint(null);
  }, []);

  useLayoutEffect(() => stop, [stop, count]);

  useEffect(() => {
    if (!isPointing) return;
    const stopFirst = () => flushSync(stop);
    window.addEventListener('keydown', stopFirst, {capture: true});
    window.addEventListener('scroll', stop, {capture: true, passive: true});
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('keydown', stopFirst, {capture: true});
      window.removeEventListener('scroll', stop, {capture: true});
      window.removeEventListener('blur', stop);
    };
  }, [isPointing, stop]);

  const leave = ({clientX: x, clientY: y}: PointerEvent) => {
    mouse.current = {x, y};
    stop();
  };

  const point = (event: PointerEvent<HTMLElement>) => {
    const {currentTarget, clientX: x, clientY: y} = event;
    const hasMoved = x !== mouse.current.x || y !== mouse.current.y;
    mouse.current = {x, y};
    if (!hasMoved || event.buttons !== 0) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      setIsPointing(true);
      latest.current.onPoint(latest.current.indexUnder(currentTarget, x));
    });
  };

  return {point, leave, stop};
}
