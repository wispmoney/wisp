import {type CSSProperties, type ReactNode, useRef, useState} from 'react';

import {useMeasured, widthOf} from '@/components/core/use-measured';
import {cn} from '@/utils/cn';

import {useHeadingFont} from '../hooks/use-heading-font';
import {type RoomKey, readSectionCounts, rememberRoom, roomOf} from '../utils/section-counts';

export function KeptRoom({
  isKept,
  isGone,
  isLoading,
  remembersAs,
  isRemembered,
  children,
}: {
  isKept: boolean;
  isGone: boolean;
  isLoading: boolean;
  remembersAs?: RoomKey;
  isRemembered: boolean;
  children: ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState({width: 0, height: 0});
  const [remembered] = useState(() => (remembersAs ? readSectionCounts()[remembersAs] : 0));
  const hasHeadingFont = useHeadingFont();
  useMeasured(
    room,
    `${isGone} ${isKept} ${isLoading} ${isRemembered} ${hasHeadingFont} ${kept.width}`,
    () => [],
    (element) => {
      const width = widthOf(element);
      const height = roomOf(element);
      if (width !== kept.width) setKept({width, height: 0});
      else if (isKept && hasHeadingFont && height > kept.height) setKept({width, height});
      if (remembersAs && isRemembered && hasHeadingFont && !isLoading)
        rememberRoom(remembersAs, element);
    },
  );
  const style = hasHeadingFont
    ? {[isLoading ? 'height' : 'minHeight']: kept.height || undefined}
    : {minHeight: remembered || undefined};
  if (isGone)
    return kept.height > 0 ? (
      <div
        className='-mt-8 folds-away'
        style={{'--folds-from': `${kept.height}px`} as CSSProperties}
      />
    ) : null;
  return (
    <div ref={room} style={style} className={cn('empty:hidden', isLoading && 'overflow-hidden')}>
      {children}
    </div>
  );
}
