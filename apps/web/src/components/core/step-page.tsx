import {ArrowLeft, X} from 'lucide-react';
import {type ReactNode, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {Button} from './button';
import {HoldRoom} from './hold-room';
import {IconButton} from './icon-button';
import {marksPageFoot} from './page-marks';
import {ScrollArea} from './scroll-area';
import {StepMovement} from './step-movement';

type StepFrameProps = {
  label: string;
  step: string;
  place: number;
  leave: {label: string; onLeave: () => void};
  onClose?: () => void;
  locked?: boolean;
  quiet?: ReactNode;
  children: ReactNode;
};

export function StepFrame({
  label,
  step,
  place,
  leave,
  onClose,
  locked = false,
  quiet,
  children,
}: StepFrameProps) {
  return (
    <ScrollArea
      label={label}
      isPage
      className='h-dvh bg-paper'
      viewportClassName='scroll-pt-step-top scroll-pb-24 overscroll-auto'
    >
      <div className='relative overflow-x-clip'>
        <main className='step-frame font-text text-ink'>
          <header className='step-top'>
            <Button
              variant='text'
              tone='ink'
              icon={<ArrowLeft aria-hidden />}
              locked={locked}
              onClick={leave.onLeave}
            >
              {leave.label}
            </Button>
            {onClose && (
              <IconButton
                variant='soft'
                label='Close'
                icon={<X />}
                locked={locked}
                onClick={onClose}
              />
            )}
          </header>
          <StepMovement step={step} place={place} className='flex flex-1 flex-col'>
            {children}
          </StepMovement>
          {quiet && (
            <footer ref={marksPageFoot} className='step-quiet'>
              {quiet}
            </footer>
          )}
        </main>
      </div>
    </ScrollArea>
  );
}

const TITLE = 'font-display text-step-title text-balance wrap-anywhere outline-none';
const INTRO = 'mt-2.25 max-w-message text-copy text-pretty wrap-anywhere text-ink-quiet';

type StepPageProps = {
  title: string;
  kicker?: string;
  art?: ReactNode;
  intro?: ReactNode;
  room?: {title: string; intro: ReactNode};
  opens?: boolean;
  holdsFoot?: boolean;
  foot?: ReactNode;
  children?: ReactNode;
  'data-testid'?: string;
};

export function StepPage({
  title,
  kicker,
  art,
  intro,
  room,
  opens = false,
  holdsFoot = false,
  foot,
  children,
  ...props
}: StepPageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus({preventScroll: true}), []);
  const drawnFoot = foot && (
    <div ref={marksPageFoot} className='step-foot'>
      {foot}
    </div>
  );
  return (
    <div
      className={cn('step-columns', opens && 'step-opens', holdsFoot && 'step-holds-foot')}
      {...props}
    >
      <div className='step-lead'>
        {art && <div className='step-art'>{art}</div>}
        {kicker && <p className='mb-3 text-fold text-action'>{kicker}</p>}
        <HoldRoom
          room={
            room
              ? [
                  <>
                    <div className={TITLE}>{room.title}</div>
                    <div className={INTRO}>{room.intro}</div>
                  </>,
                ]
              : []
          }
        >
          <h1 ref={heading} tabIndex={-1} className={TITLE}>
            {title}
          </h1>
          {intro && <div className={INTRO}>{intro}</div>}
        </HoldRoom>
      </div>
      <div className='step-body'>
        {children}
        {!holdsFoot && drawnFoot}
      </div>
      {holdsFoot && drawnFoot}
    </div>
  );
}

export function StepPoint({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className='flex items-start gap-3.5 border-rule py-3.25 not-first:border-t wide:first:pt-0'>
      <span aria-hidden className='mt-px shrink-0 text-action [&_svg]:size-5 [&_svg]:icon-stroke'>
        {icon}
      </span>
      <div className='min-w-0'>
        <h2 className='text-nav-title text-ink'>{title}</h2>
        <p className='mt-1 max-w-message text-copy text-pretty text-ink-quiet'>{children}</p>
      </div>
    </div>
  );
}
