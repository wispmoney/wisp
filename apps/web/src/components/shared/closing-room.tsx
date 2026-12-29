import {type ReactNode, useLayoutEffect, useRef} from 'react';

import {heightOf} from '@/components/core/use-measured';

type ClosingRoomProps = {isClosed: boolean; isLoading: boolean; children: ReactNode};

export function ClosingRoom({isClosed, isLoading, children}: ClosingRoomProps) {
  const own = useRef<HTMLDivElement>(null);
  const before = useRef({isClosed, height: 0});
  const hasAnswered = useRef(false);
  useLayoutEffect(() => {
    const room = own.current!;
    const {isClosed: wasClosed, height: from} = before.current;
    const to = heightOf(room);
    before.current = {isClosed, height: to};
    const isFirstAnswer = !hasAnswered.current;
    if (!isLoading) hasAnswered.current = true;
    if (isFirstAnswer || wasClosed === isClosed || from <= to) return;
    room.style.setProperty('--closes-from', `${from}px`);
    room.style.setProperty('--closes-to', `${to}px`);
    room.dataset.closes = '';
    const end = () => delete room.dataset.closes;
    room.addEventListener('animationend', end);
    return () => {
      room.removeEventListener('animationend', end);
      end();
    };
  }, [isClosed, isLoading]);
  useLayoutEffect(() => {
    const room = own.current!;
    const observer = new ResizeObserver(() => {
      before.current.height = heightOf(room);
    });
    observer.observe(room);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={own} className='flow-root closing-room'>
      {children}
    </div>
  );
}
