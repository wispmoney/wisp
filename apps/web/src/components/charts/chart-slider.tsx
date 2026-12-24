import {type KeyboardEvent, type MouseEvent, type ReactNode, useCallback} from 'react';

import {CHART_TOUCH_AREA, useChartTouch, usePinRelease} from '@/hooks/use-chart-touch';
import {cn} from '@/utils/cn';

export function ChartSlider({
  label,
  count,
  rest,
  active,
  valueText,
  indexAt,
  onActive,
  className,
  children,
  ...props
}: {
  label: string;
  count: number;
  rest: number;
  active: number | null;
  valueText: string;
  indexAt: (share: number) => number | null;
  onActive: (index: number | null) => void;
  className?: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  const at = useCallback(
    (area: HTMLElement | null, x: number) => {
      if (!area) return null;
      const box = area.getBoundingClientRect();
      return indexAt(Math.min(1, Math.max(0, (x - box.left) / box.width)));
    },
    [indexAt],
  );
  const release = useCallback(() => onActive(null), [onActive]);
  const {ref, handlers} = useChartTouch({
    show: (area, x) => onActive(at(area, x)),
    hide: release,
    readsOnTouchDown: true,
  });
  usePinRelease(active !== null, ref, release);
  const current = active ?? rest;
  const step = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return release();
    const to = {
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onActive(Math.min(count - 1, Math.max(0, to)));
  };
  return (
    <div
      {...props}
      {...handlers}
      ref={ref}
      role='slider'
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={current + 1}
      aria-valuetext={valueText}
      className={cn(
        CHART_TOUCH_AREA,
        'relative cursor-crosshair rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring',
        className,
      )}
      onPointerMove={(event) =>
        event.pointerType === 'mouse' && onActive(at(event.currentTarget, event.clientX))
      }
      onPointerLeave={(event) => event.pointerType === 'mouse' && release()}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && onActive(rest)}
      onBlur={release}
      onKeyDown={step}
      onClick={(event: MouseEvent<HTMLDivElement>) => {
        handlers.onClick();
        onActive(at(event.currentTarget, event.clientX));
      }}
    >
      {children}
    </div>
  );
}
