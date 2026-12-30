import {RotateCcw} from 'lucide-react';
import {type ReactNode, useRef} from 'react';

import {LONGEST_LIMIT, describeFailure, loadFailureText} from '@/components/shared/load-failure';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';

import {Button, InlineAction} from './button';
import {StateBlock} from './state-block';
import {useRetry} from './use-retry';

type TitledLook = {
  titleAs?: 'h1' | 'h2' | 'h3';
  children?: ReactNode;
};
type FailedLoadProps = {
  title: string;
  failure: Failure;
  className?: string;
} & (
  | {size: 'line'; isInRow?: boolean; isInForm?: undefined}
  | {size: 'line'; isInRow?: undefined; isInForm: true}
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

export const FailedLoadRoom = ({title}: {title: string}) => (
  <div className='py-3.5'>
    <FailedLineRoom title={`${title}. ${LONGEST_LIMIT}`} />
  </div>
);

export function FailedLoad({title, failure, className, ...look}: FailedLoadProps) {
  const root = useRef<HTMLDivElement>(null);
  const {retrying, tries, retry} = useRetry(root, failure.retry);
  if (look.size === 'line')
    return (
      <div ref={root} className={cn(LINE, !look.isInRow && !look.isInForm && 'py-3.5', className)}>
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

  const {size = 'section', titleAs, isBesideClose = false, children} = look;
  const {offline, description, icon: Icon} = describeFailure(failure.error);
  const words = offline ? "You're offline" : title;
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
        <Title className='font-text text-copy text-balance wrap-anywhere text-ink'>{words}</Title>
        {description && (
          <p className='text-detail text-pretty wrap-anywhere text-ink-quiet'>{description}</p>
        )}
      </div>
      <div className='flex flex-wrap items-center gap-x-6'>
        {tryAgain}
        {children}
      </div>
    </div>
  );
}
