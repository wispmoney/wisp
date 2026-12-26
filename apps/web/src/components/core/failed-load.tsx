import {RotateCcw} from 'lucide-react';
import {type ReactNode, useRef} from 'react';

import {
  FailedAt,
  describeFailure,
  failureKey,
  loadFailureText,
} from '@/components/shared/load-failure';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';

import {Button, InlineAction} from './button';
import {StateBlock} from './state-block';
import {useRetry} from './use-retry';

type TitledLook = {
  titleAs?: 'h1' | 'h2' | 'h3';
  showsCode?: boolean;
  children?: ReactNode;
};
type FailedLoadProps = {
  title: string;
  failure: Failure;
  className?: string;
} & (
  | {size: 'line'; isInRow?: boolean}
  | {size: 'header'}
  | ({size: 'page'; isBesideClose?: undefined} & TitledLook)
  | ({size?: 'section'; isBesideClose?: boolean} & TitledLook)
);

const LINE = 'font-text text-message text-pretty text-ink-soft';
const RETRYING = 'Trying again…';

export function FailedLineRoom({title}: {title: string}) {
  return (
    <span aria-hidden className={cn('invisible', LINE)}>
      <span data-words={`${title}.`} className='after:content-[attr(data-words)]' />
      <InlineAction>
        <span data-words={RETRYING} className='after:content-[attr(data-words)]' />
      </InlineAction>
    </span>
  );
}

export function FailedLoad({title, failure, className, ...look}: FailedLoadProps) {
  const root = useRef<HTMLDivElement>(null);
  const {retrying, tries, retry} = useRetry(root, failure.retry);
  if (look.size === 'line')
    return (
      <div ref={root} className={cn(LINE, !look.isInRow && 'py-3.5', className)}>
        <span key={tries} role='alert'>
          {look.isInRow ? `${title}.` : loadFailureText(title, failure.error)}
        </span>
        <InlineAction data-retry busy={retrying} busyLabel={RETRYING} onClick={retry}>
          Try again
        </InlineAction>
      </div>
    );

  if (look.size === 'header')
    return (
      <div ref={root} className={cn('flex min-w-0 flex-col items-start font-text', className)}>
        <small key={tries} role='alert' className='block max-w-full truncate text-detail text-ink'>
          {describeFailure(failure.error).offline ? "You're offline" : title}
        </small>
        <Button
          variant='text'
          height='line'
          data-retry
          busy={retrying}
          busyLabel='Trying again…'
          waitsAt='start'
          onClick={retry}
        >
          Try again
        </Button>
      </div>
    );

  const {size = 'section', titleAs, showsCode = false, isBesideClose = false, children} = look;
  const {offline, description, code, icon: Icon} = describeFailure(failure.error);
  const words = offline ? "You're offline" : title;
  const note = showsCode && code && (
    <>
      {`${code} · `}
      <FailedAt key={failureKey(failure.error)} />
    </>
  );
  const tryAgain = (
    <Button
      variant='text'
      data-retry
      icon={<RotateCcw />}
      busy={retrying}
      busyLabel='Trying again…'
      waitsAt={size === 'page' ? 'middle' : 'start'}
      onClick={retry}
    >
      Try again
    </Button>
  );
  if (size === 'page')
    return (
      <div ref={root} className={className}>
        <StateBlock
          announced
          icon={<Icon />}
          title={words}
          titleAs={titleAs}
          detail={description}
          note={note}
          action={
            <>
              {tryAgain}
              {children}
            </>
          }
        />
      </div>
    );
  const Title = titleAs ?? 'p';
  return (
    <div
      ref={root}
      className={cn(
        'flex flex-col items-start gap-1 font-text',
        isBesideClose && 'pr-10',
        className,
      )}
    >
      <div role='alert' className='flex flex-col gap-1'>
        <Title className='font-text text-copy text-pretty wrap-anywhere text-ink'>{words}</Title>
        <p className='text-detail text-pretty wrap-anywhere text-ink-quiet'>{description}</p>
      </div>
      {note && <p className='text-detail text-ink-quiet tabular-nums'>{note}</p>}
      <div className='flex flex-wrap items-center gap-x-6'>
        {tryAgain}
        {children}
      </div>
    </div>
  );
}
