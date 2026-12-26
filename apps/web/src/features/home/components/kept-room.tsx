import {type ReactNode, useEffect, useRef, useState} from 'react';

import {useMeasured, widthOf} from '@/components/core/use-measured';
import {cn} from '@/utils/cn';
import {startFont} from '@/utils/start-font';

import {roomOf} from '../utils/section-counts';

export function KeptRoom({
  isKept,
  isLoading,
  children,
}: {
  isKept: boolean;
  isLoading: boolean;
  children: ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState({width: 0, height: 0});
  const [hasHeadingFont, setHasHeadingFont] = useState(false);
  useEffect(() => {
    void startFont('Newsreader Variable').then(() => setHasHeadingFont(true));
  }, []);
  useMeasured(
    room,
    `${isKept && hasHeadingFont} ${kept.width}`,
    () => [],
    (element) => {
      const width = widthOf(element);
      const height = roomOf(element);
      if (width !== kept.width) setKept({width, height: 0});
      else if (isKept && hasHeadingFont && height > kept.height) setKept({width, height});
    },
  );
  return (
    <div
      ref={room}
      style={kept.height ? {[isLoading ? 'height' : 'minHeight']: kept.height} : undefined}
      className={cn('empty:hidden', isLoading && 'overflow-hidden')}
    >
      {children}
    </div>
  );
}
