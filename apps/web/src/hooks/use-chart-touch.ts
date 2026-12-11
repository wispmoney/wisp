import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {MouseEvent, PointerEvent, RefObject, TouchEvent} from 'react';

/** A chart surface a finger inspects: it scrolls the page only up and down, and never selects or opens a menu. */
export const CHART_TOUCH_SURFACE =
  'touch-pan-y touch-pinch-zoom select-none [-webkit-touch-callout:none]';

const HOLD_MS = 250;
const MOVE_PX = 8;

type Gesture = {
  id: number;
  x: number;
  y: number;
  inspecting: boolean;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * Shows the readout of the chart inside `area` at `x`, through Recharts' normal mouse path. Only x picks the month,
 * so a finger on the axis labels inspects it too: the event lands at the chart's middle height.
 */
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

/** How a chart shows the point at `x` and hides it again; Recharts' mouse path unless a chart draws its own. */
export type ChartPointer = {
  point: (area: HTMLDivElement | null, x: number) => void;
  leave: (area: HTMLDivElement | null) => void;
};

const RECHARTS_POINTER: ChartPointer = {point: inspectChartAt, leave: endChartInspection};

/** Touch inspects only while held; a tap remains the chart's normal click action. */
export function useChartTouch(pointer: ChartPointer = RECHARTS_POINTER) {
  const ref = useRef<HTMLDivElement>(null);
  const pointerRef = useRef(pointer);
  useLayoutEffect(() => {
    pointerRef.current = pointer;
  });
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const tapped = useRef(false);
  const [touch, setTouch] = useState(false);
  const [inspecting, setInspecting] = useState(false);

  // Recharts handles mouse/touch-move, but not pointer events or stationary touch-down.
  // Bridge inspection coordinates through its normal mouse event path, including a hold; a finger on the axis
  // labels inspects the month above it.
  const point = (x: number) => pointerRef.current.point(ref.current, x);
  const leave = () => pointerRef.current.leave(ref.current);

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
      setTouch(false);
      return;
    }
    setTouch(true);
    if (!event.isPrimary) {
      suppressClick.current = true;
      finish();
      return;
    }
    point(event.clientX);
    const current: Gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      inspecting: false,
      timer: setTimeout(() => activate(current), HOLD_MS),
    };
    gesture.current = current;
  };

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') {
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
    point(event.clientX);
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    if (current.inspecting || event.type !== 'pointerup') return finish();
    // A tap's click follows and reads the bar under the finger; the pointer leaves after it.
    clearTimeout(current.timer);
    gesture.current = null;
    tapped.current = true;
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
      // The pointer bridge owns inspection, not Recharts' native touch-move path.
      onTouchMoveCapture: (event: TouchEvent<HTMLDivElement>) => event.stopPropagation(),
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

/**
 * Lets a chart's pinned point go on Escape or a click outside `area`. On a click, not a press: the tap that pinned it is
 * a click too, and an action for the pin outside the chart must stay to be clicked.
 */
export function usePinRelease(
  pinned: boolean,
  area: RefObject<HTMLElement | null>,
  release: () => void,
) {
  const latest = useRef(release);
  useLayoutEffect(() => {
    latest.current = release;
  });
  useEffect(() => {
    if (!pinned) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Node && area.current?.contains(event.target)) return;
      latest.current();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [pinned, area]);
}
