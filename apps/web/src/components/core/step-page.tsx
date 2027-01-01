import {ArrowLeft, LoaderCircle, X} from 'lucide-react';
import {Fragment, type ReactNode, useId, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {PAGE_SCROLLER} from '@/utils/page-scroller';

import {Button} from './button';
import {HoldRoom} from './hold-room';
import {IconButton} from './icon-button';
import {marksPageFoot, marksWhatFootCovers} from './page-marks';
import {Ribbon} from './ribbon';
import {ScrollArea} from './scroll-area';
import {ScrollEdge} from './scroll-edge';
import {type StepRibbon, stepColumns} from './step-look';
import {StepMovement} from './step-movement';
import {useLineFit} from './use-line-fit';
import {useMeasured} from './use-measured';
import {useWide} from './use-wide';
import {Wordmark} from './wordmark';

export function StepSheet({
  above,
  top,
  children,
}: {
  above?: ReactNode;
  top?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className='relative overflow-x-clip bg-paper'>
      <div className='step-frame font-text text-ink'>
        {above && <div className='pt-2'>{above}</div>}
        {top && <header className='pinned-paper step-top'>{top}</header>}
        {children}
      </div>
    </div>
  );
}

type StepFrameProps = {
  above?: ReactNode;
  label: string;
  step: string;
  place: number;
  leave: {label: string; onLeave: () => void};
  skip?: {label: string; onSkip: () => void; busy?: boolean};
  onClose?: () => void;
  locked?: boolean;
  quiet?: ReactNode;
  children: ReactNode;
};

export function StepFrame({
  above,
  label,
  step,
  place,
  leave,
  skip,
  onClose,
  locked = false,
  quiet,
  children,
}: StepFrameProps) {
  const main = useRef<HTMLElement>(null);
  const wide = useWide();
  return (
    <div className='relative'>
      <ScrollArea
        label={label}
        isPage
        className='h-dvh bg-paper'
        viewportClassName='scroll-pt-step-top scroll-pb-step-foot overscroll-auto'
      >
        <main ref={main}>
          <StepSheet
            above={above}
            top={
              <>
                {skip ? (
                  <Wordmark />
                ) : (
                  <Button
                    variant='text'
                    tone='ink'
                    icon={<ArrowLeft aria-hidden />}
                    locked={locked}
                    onClick={leave.onLeave}
                  >
                    {leave.label}
                  </Button>
                )}
                <span className='flex items-center gap-4'>
                  {wide && quiet}
                  {skip && (
                    <Button variant='text' busy={skip.busy} onClick={skip.onSkip}>
                      {skip.label}
                    </Button>
                  )}
                  {!skip && onClose && (
                    <IconButton
                      variant='soft'
                      label='Close'
                      icon={<X />}
                      locked={locked}
                      onClick={onClose}
                    />
                  )}
                </span>
              </>
            }
          >
            <StepMovement isInAddress step={step} place={place} className='flex flex-1 flex-col'>
              {children}
            </StepMovement>
            {!wide && quiet && (
              <footer ref={marksPageFoot} className='step-quiet'>
                {quiet}
              </footer>
            )}
          </StepSheet>
        </main>
      </ScrollArea>
      <ScrollEdge scrollerOf={() => main.current?.closest<HTMLElement>(PAGE_SCROLLER) ?? null} />
    </div>
  );
}

export const STEP_TITLE =
  'relative font-display text-step-title text-balance wrap-anywhere outline-none wide:-mr-8';
const INTRO = 'mt-2.25 max-w-message text-copy text-pretty wrap-anywhere text-ink-quiet';

const TITLE_TRACKING = 'tracking-(--text-step-title--letter-spacing)';

function useLeavesOneAlone(words: string[]) {
  const before = useRef<HTMLSpanElement>(null);
  const [leavesOneAlone, setLeavesOneAlone] = useState(false);
  const written = (part: string) => ({
    'data-words': part,
    className: 'after:content-[attr(data-words)]',
  });
  useMeasured(
    before,
    words.join(' '),
    (element) => [element.parentElement!],
    (element) => {
      const lastLine = [...element.getClientRects()].pop()!;
      const lastWord = element.nextElementSibling!.getBoundingClientRect();
      setLeavesOneAlone(lastWord.top > lastLine.top + 1);
    },
  );
  const copy = (
    <span aria-hidden className={cn('invisible absolute inset-x-0 top-0', TITLE_TRACKING)}>
      <span ref={before} {...written(`${words.slice(0, -1).join(' ')} `)} />
      <span {...written(words[words.length - 1] ?? '')} />
    </span>
  );
  return {leavesOneAlone, copy};
}

function TitleWords({children}: {children: string}) {
  const words = children.split(/\s/);
  const [end] = /\S+\s\S+$/.exec(children) ?? [children];
  const alwaysLeavesOneAlone = words.length < 4;
  const fit = useLineFit(alwaysLeavesOneAlone ? children : end);
  const {leavesOneAlone, copy} = useLeavesOneAlone(words);
  const scale = alwaysLeavesOneAlone ? fit.scale : 1;
  return (
    <>
      {fit.copy}
      {copy}
      <span
        className={cn(
          TITLE_TRACKING,
          alwaysLeavesOneAlone && fit.staysOnLine && 'whitespace-nowrap',
        )}
        style={scale < 1 ? {fontSize: `${scale}em`} : undefined}
      >
        {alwaysLeavesOneAlone || !leavesOneAlone || !fit.fits ? (
          children
        ) : (
          <>
            {children.slice(0, -end.length)}
            <span className='inline-block'>{end}</span>
          </>
        )}
      </span>
    </>
  );
}

const tellsHeight = (name: `--${string}`) => (part: HTMLElement | null) => {
  if (!part) return;
  const page = part.parentElement!;
  const sizes = new ResizeObserver(() => page.style.setProperty(name, `${part.offsetHeight}px`));
  sizes.observe(part);
  return () => {
    sizes.disconnect();
    page.style.removeProperty(name);
  };
};

const tellsLeadHeight = tellsHeight('--step-lead-height');
const tellsFootHeight = tellsHeight('--step-foot-height');

function marksStepFoot(foot: HTMLElement | null) {
  const stops = [marksPageFoot(foot), marksWhatFootCovers(foot)];
  return () => stops.forEach((stop) => stop?.());
}

function marksHeldFoot(foot: HTMLElement | null) {
  const stops = [marksStepFoot(foot), tellsFootHeight(foot)];
  return () => stops.forEach((stop) => stop?.());
}

const ARRIVES = 'motion-safe:animate-arrive';

type StepPageProps = {
  title: string;
  kicker?: string;
  art?: ReactNode;
  ribbon?: StepRibbon;
  isRibbonTall?: boolean;
  hidesRibbon?: boolean;
  intro?: ReactNode;
  side?: ReactNode;
  room?: readonly {title: string; intro: ReactNode}[];
  holdsFoot?: boolean;
  foot?: ReactNode;
  opensVisit?: boolean;
  arrives?: boolean;
  children?: ReactNode;
  'data-testid'?: string;
};

export function RibbonPlace({
  ribbon,
  isTall = false,
  isHidden = false,
}: {
  ribbon: StepRibbon;
  isTall?: boolean;
  isHidden?: boolean;
}) {
  return (
    <div
      className={cn(
        'step-ribbon',
        isTall && 'step-ribbon-tall',
        ribbon !== 'sweep' && 'step-ribbon-gives-way',
      )}
      data-hidden={isHidden || undefined}
    >
      {ribbon !== 'room' && <Ribbon look={ribbon} />}
    </div>
  );
}

export function StepPage({
  title,
  kicker,
  art,
  ribbon,
  isRibbonTall = false,
  hidesRibbon = false,
  intro,
  side,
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
  const sideId = useId();
  useLayoutEffect(() => {
    if (!opensVisit && !page.current!.matches(':focus-within'))
      heading.current!.focus({preventScroll: true});
  }, [opensVisit]);
  const drawnFoot = foot && (
    <div ref={holdsFoot ? marksHeldFoot : marksStepFoot} className='step-foot'>
      {foot}
    </div>
  );
  return (
    <div ref={page} className={cn(stepColumns(ribbon), holdsFoot && 'step-holds-foot')} {...props}>
      <div ref={tellsLeadHeight} className='step-lead'>
        {ribbon && <RibbonPlace ribbon={ribbon} isTall={isRibbonTall} isHidden={hidesRibbon} />}
        <div className={cn(arrives && ARRIVES)}>
          {art && <div className='step-art'>{art}</div>}
          {kicker && <p className='mb-3 text-fold text-action'>{kicker}</p>}
          <HoldRoom
            room={room.map((words) => (
              <Fragment key={words.title}>
                <div className={STEP_TITLE}>
                  <TitleWords>{words.title}</TitleWords>
                </div>
                <div className={INTRO}>{words.intro}</div>
              </Fragment>
            ))}
          >
            <h1
              ref={heading}
              tabIndex={-1}
              aria-describedby={cn(intro && introId, !intro && side && sideId) || undefined}
              className={STEP_TITLE}
            >
              <TitleWords>{title}</TitleWords>
            </h1>
            {intro && (
              <div id={introId} className={INTRO}>
                {intro}
              </div>
            )}
          </HoldRoom>
          {side && (
            <div id={sideId} className='mt-5 wide:mt-6'>
              {side}
            </div>
          )}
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

type StepHintProps = {id?: string; children: ReactNode} & (
  | {icon?: ReactNode; working?: false; keepsRoomFor?: undefined}
  | {icon?: undefined; working: true; keepsRoomFor?: ReactNode}
);

const HINT = 'flex gap-2 pb-3.5 font-text text-copy text-pretty text-ink-soft';

export function StepHint({id, icon, working = false, keepsRoomFor, children}: StepHintProps) {
  const mark = working ? <LoaderCircle aria-hidden className='motion-safe:animate-spin' /> : icon;
  const hint = (
    <p id={id} role={working ? 'status' : undefined} className={HINT}>
      {mark && (
        <span className='flex h-[1lh] shrink-0 items-center text-action [&_svg]:size-4 [&_svg]:icon-stroke'>
          {mark}
        </span>
      )}
      <span className='min-w-0'>{children}</span>
    </p>
  );
  if (!keepsRoomFor) return hint;
  return (
    <div className='grid *:col-start-1 *:row-start-1'>
      {hint}
      <p aria-hidden className={cn(HINT, 'invisible')}>
        {keepsRoomFor}
      </p>
    </div>
  );
}
