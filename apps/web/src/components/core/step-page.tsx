import {ArrowLeft, X} from 'lucide-react';
import {type ReactNode, useId, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {Button} from './button';
import {HoldRoom} from './hold-room';
import {IconButton} from './icon-button';
import {marksPageFoot} from './page-marks';
import {Ribbon} from './ribbon';
import {ScrollArea} from './scroll-area';
import {StepMovement} from './step-movement';

export function StepSheet({top, children}: {top?: ReactNode; children: ReactNode}) {
  return (
    <div className='relative overflow-x-clip bg-paper'>
      <div className='step-frame font-text text-ink'>
        {top && <header className='step-top'>{top}</header>}
        {children}
      </div>
    </div>
  );
}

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
      <main>
        <StepSheet
          top={
            <>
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
            </>
          }
        >
          <StepMovement step={step} place={place} className='flex flex-1 flex-col'>
            {children}
          </StepMovement>
          {quiet && (
            <footer ref={marksPageFoot} className='step-quiet'>
              {quiet}
            </footer>
          )}
        </StepSheet>
      </main>
    </ScrollArea>
  );
}

const TITLE = 'font-display text-step-title text-balance wrap-anywhere outline-none wide:-mr-8';
const INTRO = 'mt-2.25 max-w-message text-copy text-pretty wrap-anywhere text-ink-quiet';

const ARRIVES = 'motion-safe:animate-arrive';

type StepPageProps = {
  title: string;
  kicker?: string;
  art?: ReactNode;
  ribbon?: 'weave' | 'edge' | 'room';
  hidesRibbon?: boolean;
  intro?: ReactNode;
  room?: readonly {title: string; intro: ReactNode}[];
  holdsFoot?: boolean;
  foot?: ReactNode;
  opensVisit?: boolean;
  arrives?: boolean;
  children?: ReactNode;
  'data-testid'?: string;
};

export function StepPage({
  title,
  kicker,
  art,
  ribbon,
  hidesRibbon = false,
  intro,
  room = [],
  holdsFoot = false,
  foot,
  opensVisit = false,
  arrives = false,
  children,
  ...props
}: StepPageProps) {
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const introId = useId();
  useLayoutEffect(() => {
    if (!opensVisit && !page.current!.matches(':focus-within'))
      heading.current!.focus({preventScroll: true});
  }, [opensVisit]);
  const drawnFoot = foot && (
    <div ref={marksPageFoot} className='step-foot'>
      {foot}
    </div>
  );
  return (
    <div
      ref={page}
      className={cn(
        'step-columns',
        ribbon && (ribbon === 'weave' ? 'step-opens' : 'step-ends'),
        holdsFoot && 'step-holds-foot',
      )}
      {...props}
    >
      <div className='step-lead'>
        {ribbon && (
          <div
            className={cn('step-ribbon', ribbon !== 'weave' && 'step-ribbon-gives-way')}
            data-hidden={hidesRibbon || undefined}
          >
            {ribbon !== 'room' && <Ribbon look={ribbon} />}
          </div>
        )}
        <div className={cn(arrives && ARRIVES)}>
          {art && <div className='step-art'>{art}</div>}
          {kicker && <p className='mb-3 text-fold text-action'>{kicker}</p>}
          <HoldRoom
            room={room.map((words) => (
              <>
                <div className={TITLE}>{words.title}</div>
                <div className={INTRO}>{words.intro}</div>
              </>
            ))}
          >
            <h1
              ref={heading}
              tabIndex={-1}
              aria-describedby={intro ? introId : undefined}
              className={TITLE}
            >
              {title}
            </h1>
            {intro && (
              <div id={introId} className={INTRO}>
                {intro}
              </div>
            )}
          </HoldRoom>
        </div>
      </div>
      <div className={cn('step-body', arrives && ARRIVES)}>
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
