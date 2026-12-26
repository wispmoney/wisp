import {CircleAlert} from 'lucide-react';
import {type ReactNode, useEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

export type FailureInPlace = {text: string | undefined; room: readonly [string, ...string[]]};
export type GrowingFailure = Pick<FailureInPlace, 'text'> & Partial<FailureInPlace>;

const ICON = <CircleAlert aria-hidden className='mr-1 inline size-[1.1em] align-[-0.19em]' />;

export const FailureWords = ({text}: {text: string}) => (
  <span className='font-text'>
    {ICON}
    {text}
  </span>
);

export const FailureWidth = ({text}: {text: string}) => (
  <span
    aria-hidden
    data-words={text}
    className='invisible absolute font-text whitespace-nowrap after:content-[attr(data-words)]'
  >
    {ICON}
  </span>
);

type GivesWayProps = {
  failure: GrowingFailure;
  id?: string;
  announced?: boolean;
  className?: string;
  children: ReactNode;
};

export function GivesWay({
  failure: {text, room},
  id,
  announced = true,
  className,
  children,
}: GivesWayProps) {
  return (
    <span
      className={cn(
        'grid grid-cols-1 items-center font-text *:col-start-1 *:row-start-1 *:min-w-0 [&_svg]:icon-stroke',
        className,
      )}
    >
      <span
        data-gives-way
        className={cn('wrap-anywhere', text !== undefined && 'pointer-events-none opacity-0')}
      >
        {children}
      </span>
      {room?.map((words) => (
        <span
          key={words}
          aria-hidden
          data-words={words}
          className='invisible after:content-[attr(data-words)]'
        >
          {ICON}
        </span>
      ))}
      <span id={id} role={announced ? 'alert' : undefined} className='text-negative'>
        {text !== undefined && <FailureWords text={text} />}
      </span>
    </span>
  );
}

function isInView(line: HTMLElement) {
  const {left, top, bottom, width} = line.getBoundingClientRect();
  return [top + 1, bottom - 1].every((y) =>
    line.contains(document.elementFromPoint(left + width / 2, y)),
  );
}

type FailingLineProps = Pick<GivesWayProps, 'failure' | 'id' | 'children'>;

export function FailingLine({failure, id, children}: FailingLineProps) {
  const line = useRef<HTMLSpanElement>(null);
  const {text} = failure;
  const lastText = useRef(text);
  useEffect(() => {
    if (text !== undefined && text !== lastText.current && !isInView(line.current!))
      line.current!.scrollIntoView({block: 'nearest'});
    lastText.current = text;
  }, [text]);
  return (
    <span ref={line} className='block'>
      <GivesWay failure={failure} id={id} className='items-start'>
        {children}
      </GivesWay>
    </span>
  );
}
