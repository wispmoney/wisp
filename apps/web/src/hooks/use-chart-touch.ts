import {useCallback, useEffect, useLayoutEffect, useRef} from 'react';
import type {DragEvent, MouseEvent, PointerEvent, TouchEvent} from 'react';

const HOLD_MS = 250;
const MOVE_PX = 8;

type Gesture = {
  id: number;
  x: number;
  y: number;
  inspecting: boolean;
  timer: ReturnType<typeof setTimeout>;
};

export const CHART_TOUCH_AREA =
  'touch-pan-y touch-pinch-zoom select-none [-webkit-touch-callout:none]';

export function useChartTouch(show: (area: HTMLDivElement | null, x: number) => void) {
  const latest = useRef(show);
  useLayoutEffect(() => {
    latest.current = show;
  });
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const mousePress = useRef({x: 0, y: 0});

  const point = (x: number) => latest.current(ref.current, x);

  const finish = useCallback(() => {
    if (gesture.current) clearTimeout(gesture.current.timer);
    gesture.current = null;
  }, []);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) finish();
    };
    window.addEventListener('blur', finish);
    document.addEventListener('visibilitychange', hide);
    return () => {
      if (gesture.current) clearTimeout(gesture.current.timer);
      window.removeEventListener('blur', finish);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [finish]);

  const activate = (current: Gesture) => {
    clearTimeout(current.timer);
    current.inspecting = true;
    suppressClick.current = true;
    ref.current?.setPointerCapture(current.id);
  };

  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    if (event.pointerType === 'mouse') {
      mousePress.current = {x: event.clientX, y: event.clientY};
      return;
    }
    if (!event.isPrimary) {
      suppressClick.current = true;
      finish();
      return;
    }
    const current: Gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      inspecting: false,
      timer: setTimeout(() => {
        activate(current);
        point(current.x);
      }, HOLD_MS),
    };
    gesture.current = current;
  };

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') {
      const {x, y} = mousePress.current;
      if (
        event.buttons &&
        Math.max(Math.abs(event.clientX - x), Math.abs(event.clientY - y)) >= MOVE_PX
      )
        suppressClick.current = true;
      return;
    }
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.inspecting) {
      const dx = Math.abs(event.clientX - current.x);
      const dy = Math.abs(event.clientY - current.y);
      if (Math.max(dx, dy) < MOVE_PX) return;
      if (dy >= dx) {
        suppressClick.current = true;
        finish();
        return;
      }
      activate(current);
    }
    point(event.clientX);
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    if (current.inspecting || event.type !== 'pointerup') return finish();
    clearTimeout(current.timer);
    gesture.current = null;
    point(event.clientX);
  };

  return {
    ref,
    handlers: {
      onPointerDownCapture,
      onPointerMoveCapture,
      onPointerUpCapture: end,
      onPointerCancelCapture: end,
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) end(event);
      },
      // apps/web/docs/frontend-conventions.md, "Charts": a chart library never sees a finger's moves.
      onTouchMoveCapture: (event: TouchEvent<HTMLDivElement>) => event.stopPropagation(),
      onDragStart: (event: DragEvent<HTMLDivElement>) => event.preventDefault(),
      onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
        if (gesture.current) event.preventDefault();
      },
      onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
        if (suppressClick.current && event.detail > 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}

export function usePinRelease(
  pinned: boolean,
  isPart: (target: Node) => boolean,
  release: () => void,
) {
  const latest = useRef({isPart, release});
  useLayoutEffect(() => {
    latest.current = {isPart, release};
  });
  useEffect(() => {
    if (!pinned) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Node && latest.current.isPart(event.target)) return;
      latest.current.release();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [pinned]);
}
