import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {DragEvent, MouseEvent, PointerEvent, TouchEvent} from 'react';

const HOLD_MS = 250;
const MOVE_PX = 8;

type Gesture = {
  id: number;
  x: number;
  y: number;
  inspecting: boolean;
  hasRead: boolean;
  timer: ReturnType<typeof setTimeout>;
};

function inspectChartAt(area: Element | null, x: number) {
  const chart = area?.querySelector('.recharts-wrapper');
  if (!chart) return;
  const box = chart.getBoundingClientRect();
  chart.dispatchEvent(
    new window.MouseEvent('mousemove', {
      bubbles: true,
      clientX: x,
      clientY: box.top + box.height / 2,
    }),
  );
}

function endChartInspection(area: Element | null) {
  area
    ?.querySelector('.recharts-wrapper')
    ?.dispatchEvent(new window.MouseEvent('mouseout', {bubbles: true}));
}

type Inspection = {
  show: (area: HTMLDivElement | null, x: number, y: number) => boolean | void;
  hide?: (area: HTMLDivElement | null) => void;
  readsOnTouchDown?: boolean;
  canStartAt?: (area: HTMLDivElement, x: number, y: number) => boolean;
  followsEveryWay?: boolean;
};

export const CHART_TOUCH_AREA =
  'touch-pan-y touch-pinch-zoom select-none [-webkit-touch-callout:none]';

const RECHARTS: Inspection = {
  show: inspectChartAt,
  hide: endChartInspection,
  readsOnTouchDown: true,
};

export function useChartTouch(inspection = RECHARTS) {
  const {followsEveryWay = false} = inspection;
  const latest = useRef(inspection);
  useLayoutEffect(() => {
    latest.current = inspection;
  });
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const tapped = useRef(false);
  const mousePress = useRef({x: 0, y: 0});
  const [touch, setTouch] = useState(false);
  const [inspecting, setInspecting] = useState(false);

  // Recharts: handles mouse/touch-move, but not pointer events or stationary touch-down.
  const point = (x: number, y: number) => {
    const hasRead = latest.current.show(ref.current, x, y) !== false;
    if (gesture.current && hasRead) gesture.current.hasRead = true;
  };
  const leave = () => latest.current.hide?.(ref.current);

  const finish = useCallback(() => {
    if (gesture.current) clearTimeout(gesture.current.timer);
    gesture.current = null;
    setInspecting(false);
    leave();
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

  useEffect(() => {
    const area = ref.current;
    if (!area || !followsEveryWay) return;
    const holdPage = (event: Event) => {
      if (gesture.current?.hasRead && event.cancelable) event.preventDefault();
    };
    // React: listens to touchmove passively, which can't stop the page from scrolling.
    area.addEventListener('touchmove', holdPage, {passive: false});
    return () => area.removeEventListener('touchmove', holdPage);
  }, [followsEveryWay]);

  const activate = (current: Gesture) => {
    clearTimeout(current.timer);
    current.inspecting = true;
    suppressClick.current = true;
    ref.current?.setPointerCapture(current.id);
    setInspecting(true);
  };

  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    tapped.current = false;
    if (event.pointerType === 'mouse') {
      mousePress.current = {x: event.clientX, y: event.clientY};
      setTouch(false);
      return;
    }
    setTouch(true);
    if (!event.isPrimary) {
      suppressClick.current = true;
      finish();
      return;
    }
    const {canStartAt} = latest.current;
    if (canStartAt && !canStartAt(event.currentTarget, event.clientX, event.clientY)) return;
    if (latest.current.readsOnTouchDown) point(event.clientX, event.clientY);
    const current: Gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      inspecting: false,
      hasRead: false,
      timer: setTimeout(() => {
        activate(current);
        point(current.x, current.y);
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
      setTouch(false);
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
    point(event.clientX, event.clientY);
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    if (current.inspecting || event.type !== 'pointerup') return finish();
    clearTimeout(current.timer);
    gesture.current = null;
    tapped.current = true;
    if (!latest.current.readsOnTouchDown) point(event.clientX, event.clientY);
  };

  return {
    ref,
    touch,
    inspecting,
    handlers: {
      onPointerDownCapture,
      onPointerMoveCapture,
      onPointerUpCapture: end,
      onPointerCancelCapture: end,
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) end(event);
      },
      // apps/web/docs/frontend-conventions.md, "Charts": a chart library never sees a finger's moves.
      [followsEveryWay ? 'onTouchMove' : 'onTouchMoveCapture']: (
        event: TouchEvent<HTMLDivElement>,
      ) => event.stopPropagation(),
      onDragStart: (event: DragEvent<HTMLDivElement>) => event.preventDefault(),
      onKeyDownCapture: () => setTouch(false),
      onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
        if (gesture.current) event.preventDefault();
      },
      onClick: () => {
        if (!tapped.current) return;
        tapped.current = false;
        leave();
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
