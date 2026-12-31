import {CircleAlert} from 'lucide-react';
import {type ReactNode, useEffect, useRef} from 'react';

import {bringIntoView} from '@/utils/bring-into-view';
import {cn} from '@/utils/cn';

export type FailureInPlace = {text: string | undefined; room: readonly [string, ...string[]]};
type GrowingInForm = {text: string | undefined; room?: undefined; growsInForm: true};

const ICON = (
  <CircleAlert
    aria-hidden
    className='mr-(--failure-gap) inline size-(--failure-icon) align-[-0.19em]'
  />
);

export const FailureWords = ({text}: {text: string}) => (
  <span className='failure-line font-text'>
    {ICON}
    {text}
  </span>
);

export const FailureWidth = ({text}: {text: string}) => (
  <span
    aria-hidden
    data-words={text}
    className='invisible absolute failure-line font-text whitespace-nowrap after:content-[attr(data-words)]'
  >
    {ICON}
  </span>
);

type GivesWayProps = {
  failure: FailureInPlace | GrowingInForm;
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
          className='invisible failure-line after:content-[attr(data-words)]'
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

type FailingLineProps = Pick<GivesWayProps, 'failure' | 'id'> & {children?: ReactNode};

export function FailingLine({failure, id, children}: FailingLineProps) {
  const line = useRef<HTMLSpanElement>(null);
  const {text} = failure;
  const lastText = useRef(text);
  useEffect(() => {
    if (text !== undefined && text !== lastText.current) bringIntoView(line.current!);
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

export const FailureAboveButton = ({
  failure,
  children,
}: Pick<FailingLineProps, 'failure' | 'children'>) => (
  <div data-above-button className='font-text text-copy text-pretty'>
    <FailingLine failure={failure}>{children}</FailingLine>
  </div>
);
