import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useId,
  useImperativeHandle,
} from 'react';

import {CHART_TOUCH_AREA, useChartTouch} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

import {usePointing} from './use-pointing';

export type ReadingAreaProps = {[data: `data-${string}`]: string | undefined} & {
  ref?: RefObject<HTMLDivElement | null>;
  label: string;
  valueText: string;
  description?: string;
  at: number;
  isPicked: boolean;
  endsBeforeLayer?: boolean;
  onPick: (index: number | null) => void;
  onPoint: (index: number | null) => void;
  onSettle?: () => void;
  onOpen?: () => void;
};

type AreaProps = ReadingAreaProps & {
  count: number;
  indexAt: (share: number) => number;
  pageStep?: number;
  children: ReactNode;
};

export function ReadingArea({
  ref,
  label,
  valueText,
  description,
  at,
  isPicked,
  endsBeforeLayer = false,
  count,
  indexAt,
  pageStep,
  onPick,
  onPoint,
  onSettle,
  onOpen,
  children,
  ...data
}: AreaProps) {
  const descriptionId = useId();
  const indexUnder = (area: HTMLElement, clientX: number) => {
    const box = area.getBoundingClientRect();
    return indexAt(Math.min(1, Math.max(0, (clientX - box.left) / box.width)));
  };
  const pick = (area: HTMLElement | null, clientX: number) => onPick(indexUnder(area!, clientX));
  const {point, leave, stop} = usePointing({count, indexUnder, onPoint});
  const {ref: plot, handlers} = useChartTouch({show: pick});
  useImperativeHandle(ref, () => plot.current!);
  const onMouse = (event: PointerEvent<HTMLDivElement>) => {
    const {currentTarget, pointerId, pointerType} = event;
    if (pointerType !== 'mouse') return;
    if (event.type === 'pointerdown' && event.button === 0)
      currentTarget.setPointerCapture(pointerId);
    if (currentTarget.hasPointerCapture(pointerId)) return pick(currentTarget, event.clientX);
    if (event.type === 'pointermove') point(event);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter') return onOpen?.();
    if (event.key === 'Escape') {
      if (!isPicked || (!endsBeforeLayer && event.currentTarget.closest('[data-layer]'))) return;
      event.preventDefault();
      return onPick(null);
    }
    const to = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ...(pageStep && {PageDown: at - pageStep, PageUp: at + pageStep}),
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onPick(Math.min(count - 1, Math.max(0, to)));
  };
  return (
    <div className='scroll-ring relative isolate grid rounded-focus'>
      <div
        ref={plot}
        role='slider'
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={at + 1}
        aria-valuetext={valueText}
        aria-describedby={description && descriptionId}
        className={cn(
          CHART_TOUCH_AREA,
          'relative cursor-pointer outline-none after:absolute after:inset-x-0 after:top-full after:h-tick-gap',
        )}
        data-ends-on-escape={(isPicked && endsBeforeLayer) || undefined}
        {...data}
        {...handlers}
        onPointerDown={(event) => {
          stop();
          onMouse(event);
        }}
        onPointerMove={onMouse}
        onPointerLeave={leave}
        onPointerUp={onSettle}
        onLostPointerCapture={(event) => {
          handlers.onLostPointerCapture(event);
          onSettle?.();
        }}
        onKeyUp={onSettle}
        onBlur={onSettle}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
      {description && (
        <p id={descriptionId} hidden>
          {description}
        </p>
      )}
    </div>
  );
}
