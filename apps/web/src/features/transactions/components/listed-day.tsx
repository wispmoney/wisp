import {deepEqual} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';
import {type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState} from 'react';

import {heightOf} from '@/components/core/use-measured';
import {useIsWide} from '@/hooks/use-is-wide';

type Content = {transactions: BankTransaction[]; total: string | null; isWide: boolean};

const drawnDays = new WeakMap<BankTransaction, {content: Content; height: number}>();

function knownHeight(content: Content) {
  const drawn = drawnDays.get(content.transactions[0]!);
  return drawn && deepEqual(drawn.content, content) ? drawn.height : null;
}

const drawOnce = (day: HTMLElement) => day.style.setProperty('content-visibility', 'visible');
const drawWhenNear = (day: HTMLElement) => day.style.removeProperty('content-visibility');

type ListedDayProps = {
  name: string;
  transactions: BankTransaction[];
  total: string | null;
  children: ReactNode;
};

export function ListedDay({name, transactions, total, children}: ListedDayProps) {
  const ref = useRef<HTMLElement>(null);
  const given = {transactions, total, isWide: useIsWide()};
  const [content, setContent] = useState<Content>(given);
  if (!deepEqual(content, given)) setContent(given);
  const [height] = useState(() => knownHeight(content));
  const [first] = transactions;
  const measured = useRef(height === null ? null : content);
  useLayoutEffect(() => {
    const day = ref.current!;
    if (measured.current !== content) drawOnce(day);
    const observer = new ResizeObserver(() => {
      const drawn = heightOf(day);
      if (drawn === 0) return;
      measured.current = content;
      drawnDays.set(first!, {content, height: drawn});
      drawWhenNear(day);
    });
    observer.observe(day);
    return () => observer.disconnect();
  }, [content, first]);
  return (
    <section
      ref={ref}
      aria-label={name}
      className='drawn-near'
      style={height === null ? undefined : ({'--day-height': `${height}px`} as CSSProperties)}
    >
      {children}
    </section>
  );
}
