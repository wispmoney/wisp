import {type ReactNode, useRef, useState} from 'react';

import {useMeasured} from '@/components/core/use-measured';

import {roomOf} from '../utils/section-counts';

export function KeptRoom({
  isFailed,
  scope,
  children,
}: {
  isFailed: boolean;
  scope: string;
  children: ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState({scope, height: 0});
  useMeasured(
    room,
    isFailed ? scope : null,
    () => [],
    (element) => setFailed({scope, height: roomOf(element)}),
  );
  const height = failed.scope === scope ? failed.height : 0;
  return (
    <div
      ref={room}
      style={isFailed || height === 0 ? undefined : {minHeight: height}}
      className='empty:hidden'
    >
      {children}
    </div>
  );
}
