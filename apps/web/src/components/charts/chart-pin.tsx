import type {CSSProperties, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

export const ChartPin = ({
  ref,
  className,
  style,
  children,
}: {
  ref?: Ref<HTMLSpanElement>;
  className: string;
  style: CSSProperties;
  children: ReactNode;
}) => (
  <span
    ref={ref}
    data-chart-pin=''
    className={cn(
      'absolute flex min-h-pin -translate-x-1/2 items-center rounded-pin border border-rule bg-paper px-2.25 py-1 text-pin whitespace-nowrap text-ink shadow-pin',
      className,
    )}
    style={style}
  >
    {children}
  </span>
);
