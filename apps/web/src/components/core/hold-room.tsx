import type {ReactNode} from 'react';

export function HoldRoom({room, children}: {room: ReactNode[]; children: ReactNode}) {
  return (
    <div className='grid grid-cols-1 *:col-start-1 *:row-start-1'>
      <div>{children}</div>
      {room.map((content, i) => (
        <div key={i} aria-hidden className='invisible'>
          {content}
        </div>
      ))}
    </div>
  );
}
