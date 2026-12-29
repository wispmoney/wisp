import type {ReactNode} from 'react';

export function StickyHeading({children}: {children: ReactNode}) {
  return (
    <div className='pinned-paper top-(--group-top,0px) z-10 -mt-1 pt-1 short:top-auto'>
      {children}
    </div>
  );
}
