import type {ReactNode} from 'react';

import {useRememberedRoom} from '../hooks/use-remembered-room';
import type {RoomKey} from '../utils/section-counts';

export function RememberedRoom({
  as,
  isRemembered = true,
  height,
  children,
}: {
  as: RoomKey;
  isRemembered?: boolean;
  height?: number;
  children: ReactNode;
}) {
  return (
    <div
      ref={useRememberedRoom<HTMLDivElement>(as, isRemembered)}
      style={height ? {minHeight: height} : undefined}
    >
      {children}
    </div>
  );
}
