import {Dialog} from '@base-ui/react/dialog';
import {Drawer} from '@base-ui/react/drawer';
import {Popover} from '@base-ui/react/popover';
import {ArrowLeft, X} from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

import {closeOlderDialogOver} from '@/hooks/use-escape-to-topmost';
import {cn} from '@/utils/cn';

import {IconButton} from './icon-button';
import {LayerSteps, useLayerSteps} from './layer-steps';
import {ignoresNotices, isInNotices} from './notice';
import {marksLayerOpen, topmostOlderDialog, wasPressForOlderDialog} from './page-marks';
import {POPOVER_FRAME, SCREEN_EDGE_GAP} from './popup';
import {PopupContent} from './popup-content';
import {ScrollArea} from './scroll-area';
import {KEEPS_SIDE, usePopupPlace} from './use-popup-place';
import {useWide} from './use-wide';

type Presentation = 'sheet' | 'popover' | 'panel' | 'dialog';

type Opener = HTMLElement | null;

export type LayerProps = {
  open: boolean;
  alreadyOpen?: boolean;
  onClose: () => void;
  opener: Opener | (() => Opener);
  returnTo?: () => Opener | false;
  panel?: HTMLElement | null;
  above?: boolean;
  roomy?: 'side' | 'middle';
  action?: ReactNode;
  children: ReactNode;
} & (
  | {steps: true; title?: undefined; onBack?: undefined; footer?: undefined}
  | {steps?: false; title: string; onBack?: () => void; footer?: ReactNode}
);

const FOCUS_TRAP = '[role="dialog"]:not([data-layer])';

const openerOf = (opener: LayerProps['opener']) =>
  typeof opener === 'function' ? opener() : opener;

type ChangeDetails = {reason: string; event: Event; cancel: () => void};

const STEP_OPENER = 'button, a, input, [role="option"]';

const openPanels: HTMLElement[] = [];

const HEADER: Record<Presentation, string> = {
  sheet: 'min-h-sheet-header justify-center mb-1.25',
  popover: 'min-h-popover-header justify-center mb-1.5',
  panel: 'min-h-panel-header gap-3 mb-2.5',
  dialog: 'min-h-sheet-header gap-3 mb-2.5',
};

const BLEED: Record<Presentation, {area: string; content: string; whole: string}> = {
  sheet: {area: '-mx-edge', content: 'px-edge', whole: 'whole:-mx-edge whole:px-edge'},
  popover: {area: '-mx-4.5', content: 'px-4.5', whole: 'whole:-mx-4.5 whole:px-4.5'},
  panel: {area: '-mx-3', content: 'px-3', whole: 'whole:-mx-3 whole:px-3'},
  dialog: {area: '-mx-6', content: 'px-6', whole: 'whole:-mx-6 whole:px-6'},
};

const ROOMY = {
  side: 'inset-y-2 right-2 [--spacing-popover-max:var(--spacing-side-content)] motion-safe:data-starting-style:translate-x-full motion-safe:data-ending-style:translate-x-full',
  middle:
    'top-1/2 left-1/2 max-h-middle-layer -translate-1/2 [--spacing-popover-max:var(--spacing-middle-content)]',
} as const;

function Body({
  title,
  content,
  onAttached,
  presentation,
}: {
  title: string;
  content: HTMLElement;
  onAttached: () => void;
  presentation: Presentation;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.append(content);
    onAttached();
    return () => content.remove();
  }, [content, onAttached]);
  return (
    <ScrollArea
      data-popup-body
      label={title}
      className={cn('min-h-0 flex-1 rounded-focus whole:flex-none', BLEED[presentation].area)}
      viewportClassName='scroll-py-focus-room whole:overscroll-auto'
    >
      <div ref={host} className={cn('pb-2', BLEED[presentation].content)} />
    </ScrollArea>
  );
}

type HeaderProps = {
  presentation: Presentation;
  title: string;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  titleId?: string;
  decorative?: boolean;
  onBack?: () => void;
  backLocked?: boolean;
  onClose: () => void;
  action?: ReactNode;
};

export function LayerHeader({
  presentation,
  title,
  titleRef,
  titleId,
  decorative = false,
  onBack,
  backLocked,
  onClose,
  action,
}: HeaderProps) {
  const centred = presentation === 'sheet' || presentation === 'popover';
  const close = (
    <IconButton
      variant='soft'
      label='Close'
      icon={<X />}
      tabIndex={decorative ? -1 : undefined}
      className={cn(centred && 'absolute right-0')}
    />
  );
  return (
    <header
      aria-hidden={decorative || undefined}
      className={cn('relative flex shrink-0 items-center', HEADER[presentation])}
    >
      {onBack && (
        <IconButton
          variant='soft'
          label='Back'
          icon={<ArrowLeft />}
          locked={backLocked}
          onClick={onBack}
          className={cn(centred && 'absolute left-0')}
        />
      )}
      <h2
        ref={titleRef}
        id={titleId}
        tabIndex={-1}
        className={cn(
          'min-w-0 font-text text-balance wrap-anywhere text-ink outline-none',
          !centred
            ? 'flex-1 text-panel-title'
            : 'px-[calc(var(--spacing-layer-button)+--spacing(1))] text-center text-sheet-title',
        )}
      >
        {title}
      </h2>
      {action && !(centred && onBack) && (
        <span className={cn('flex shrink-0', centred ? 'absolute left-0' : '-mr-0.5')}>
          {action}
        </span>
      )}
      {presentation === 'popover' && !decorative ? (
        <Popover.Close render={close} />
      ) : (
        <IconButton {...close.props} onClick={onClose} />
      )}
    </header>
  );
}

function Footer({children}: {children: ReactNode}) {
  return (
    <footer className='flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-rule pt-3'>
      {children}
    </footer>
  );
}

function StepFooter({content}: {content: HTMLElement}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.append(content);
    return () => content.remove();
  }, [content]);
  return (
    <Footer>
      <div ref={host} className='contents' />
    </Footer>
  );
}

export function Layer({
  open,
  alreadyOpen = false,
  onClose,
  opener,
  returnTo,
  panel,
  above = false,
  roomy,
  action,
  children,
  ...named
}: LayerProps) {
  const {step, steps} = useLayerSteps();
  const title = named.steps ? (step?.title ?? '') : named.title;
  const stepBack = step?.hasBack ? () => steps.backRef.current?.() : undefined;
  const onBack = named.steps ? stepBack : named.onBack;
  const backLocked = step?.backLocked ?? false;
  const goBack = backLocked ? undefined : onBack;
  const stepFooter = step?.hasFooter && <StepFooter content={steps.footer} />;
  const footer = named.steps ? stepFooter : named.footer && <Footer>{named.footer}</Footer>;
  const wide = useWide();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [bodyNode] = useState(() => {
    const body = document.createElement('div');
    return body;
  });
  const [attached, setAttached] = useState(false);
  const attach = useCallback(() => setAttached(true), []);
  const detach = useCallback(() => setAttached(false), []);
  const [canOpen, setCanOpen] = useState(alreadyOpen);
  const allowOpening = useCallback(() => setCanOpen(true), []);
  const popupOpen = open && canOpen;
  useStepFocus(open && title !== '', title, titleRef, bodyNode);

  let presentation: Presentation = 'sheet';
  if (wide && roomy) presentation = 'dialog';
  else if (wide) presentation = panel === undefined ? 'popover' : 'panel';
  const returnFocus = () => {
    const wanted = returnTo?.();
    if (wanted === false) return false;
    const target = wanted ?? openerOf(opener);
    return target?.isConnected ? target : true;
  };
  const [beneath, setBeneath] = useState<HTMLElement>();
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setBeneath(openerOf(opener) ? undefined : topmostOlderDialog());
  }
  const container = openerOf(opener)?.closest<HTMLElement>(FOCUS_TRAP) ?? beneath;
  const openerBox = useRef<DOMRect | undefined>(undefined);
  const anchor = {
    getBoundingClientRect: () => {
      const target = openerOf(opener);
      if (target?.isConnected) openerBox.current = target.getBoundingClientRect();
      return openerBox.current ?? new DOMRect();
    },
  };
  const isForOlderDialog = ({reason, event}: ChangeDetails) => {
    if (reason === 'outside-press') return wasPressForOlderDialog();
    if (reason !== 'escape-key') return false;
    return (!container && event.defaultPrevented) || closeOlderDialogOver(bodyNode);
  };
  const change = ignoresNotices((next: boolean, details: ChangeDetails) => {
    if (next) return;
    if (isForOlderDialog(details)) details.cancel();
    else if (goBack && details.reason !== 'close-press') {
      details.cancel();
      goBack();
    } else onClose();
  });
  usePressBeside(popupOpen && presentation === 'sheet' ? container : undefined, goBack ?? onClose);
  const {side, whole, gap, onParts} = usePopupPlace(
    popupOpen,
    openerOf(opener),
    above ? 'top' : 'bottom',
  );
  const settled = (isOpen: boolean) => {
    if (!isOpen) detach();
  };

  const header = (
    <LayerHeader
      presentation={presentation}
      title={title}
      titleRef={titleRef}
      onBack={onBack}
      backLocked={backLocked}
      onClose={onClose}
      action={action}
    />
  );
  const content = (
    <PopupContent
      whole={presentation === 'popover' && whole}
      onParts={onParts}
      className={BLEED[presentation].whole}
    >
      {header}
      <Body title={title} content={bodyNode} onAttached={attach} presentation={presentation} />
      {footer}
    </PopupContent>
  );

  return (
    <>
      <ClosedFirst onRendered={allowOpening} />
      {attached && createPortal(<LayerSteps value={steps}>{children}</LayerSteps>, bodyNode)}
      {presentation === 'sheet' && (
        <Drawer.Root open={popupOpen} onOpenChange={change} onOpenChangeComplete={settled}>
          <Drawer.VirtualKeyboardProvider>
            <Drawer.Portal container={container} className={container && 'absolute'}>
              <Drawer.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
              <Drawer.Viewport className='fixed inset-0 z-40 flex items-end justify-center'>
                <Drawer.Popup
                  initialFocus={titleRef}
                  finalFocus={returnFocus}
                  aria-labelledby={undefined}
                  aria-label={title}
                  ref={marksLayerOpen}
                  data-layer='sheet'
                  className={cn(
                    'relative flex w-full max-w-sheet flex-col overflow-clip rounded-t-sheet bg-paper font-text text-ink shadow-float outline-none',
                    'px-edge pt-3.5 pb-[max(env(safe-area-inset-bottom),--spacing(3))]',
                    'sheet-height',
                    'transition-transform duration-enter ease-settle',
                    'data-ending-style:translate-y-full data-swiping:transition-none motion-safe:data-starting-style:translate-y-full',
                    'before:absolute before:top-2 before:left-[calc(50%-var(--spacing-handle-width)/2)] before:h-handle-height before:w-handle-width before:rounded-full before:bg-handle',
                  )}
                >
                  {content}
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          </Drawer.VirtualKeyboardProvider>
        </Drawer.Root>
      )}
      {presentation === 'dialog' && roomy && (
        <Dialog.Root open={popupOpen} onOpenChange={change} onOpenChangeComplete={settled}>
          <Dialog.Portal container={container} className={container && 'absolute'}>
            <Dialog.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
            <Dialog.Popup
              initialFocus={titleRef}
              finalFocus={returnFocus}
              aria-label={title}
              ref={marksLayerOpen}
              data-layer='dialog'
              data-roomy={roomy}
              className={cn(
                'fixed z-40 flex w-wide-layer flex-col overflow-clip rounded-popover border border-rule bg-paper px-6 pt-3 pb-4 font-text text-ink shadow-lift outline-none',
                'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0',
                ROOMY[roomy],
              )}
            >
              {content}
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {presentation === 'popover' && (
        <Popover.Root open={popupOpen} onOpenChange={change} onOpenChangeComplete={settled} modal>
          <Popover.Portal container={container} className={container && 'absolute'}>
            <Popover.Positioner
              anchor={above ? anchor : openerOf(opener)}
              side={side}
              collisionAvoidance={KEEPS_SIDE}
              align={above ? 'center' : 'end'}
              sideOffset={gap}
              collisionPadding={SCREEN_EDGE_GAP}
              positionMethod='fixed'
              className='z-40'
            >
              <Popover.Popup
                initialFocus={titleRef}
                finalFocus={returnFocus}
                aria-label={title}
                ref={marksLayerOpen}
                data-layer='popover'
                className={POPOVER_FRAME}
              >
                {content}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      {(open || attached) && presentation === 'panel' && panel && (
        <Panel
          open={open}
          movesIn={!alreadyOpen && !attached}
          title={title}
          titleRef={titleRef}
          host={panel}
          returnTo={opener}
          onEscape={() => (goBack ?? onClose)()}
          onClosed={detach}
        >
          {content}
        </Panel>
      )}
    </>
  );
}

// Base UI: a popup whose root first renders open gets no starting style, so it appears without moving.
function ClosedFirst({onRendered}: {onRendered: () => void}) {
  useLayoutEffect(onRendered, [onRendered]);
  return null;
}

function Panel({
  open,
  movesIn,
  title,
  titleRef,
  host,
  returnTo,
  onEscape,
  onClosed,
  children,
}: {
  open: boolean;
  movesIn: boolean;
  title: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  host: HTMLElement;
  returnTo: LayerProps['opener'];
  onEscape: () => void;
  onClosed: () => void;
  children: ReactNode;
}) {
  const [entering] = useState(movesIn);
  useEffect(() => {
    titleRef.current?.focus({preventScroll: true});
  }, [titleRef]);
  useEffect(() => {
    if (open) return;
    onClosed();
    const target = openerOf(returnTo);
    if (target?.isConnected) target.focus({preventScroll: true});
  }, [open, onClosed, returnTo]);
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    const self = aside.current!;
    let focused: Element | null = null;
    const remember = (event: FocusEvent) => (focused = event.target as Element);
    const observer = new MutationObserver(() => {
      // eslint-disable-next-line no-restricted-properties -- asks whether focus was lost, not where to return it
      if (!focused || focused.isConnected || document.activeElement !== document.body) return;
      focused = null;
      titleRef.current?.focus({preventScroll: true});
    });
    self.addEventListener('focusin', remember);
    observer.observe(self, {childList: true, subtree: true});
    return () => {
      self.removeEventListener('focusin', remember);
      observer.disconnect();
    };
  }, [titleRef]);
  const latestOnEscape = useRef(onEscape);
  useEffect(() => {
    latestOnEscape.current = onEscape;
  });
  useEffect(() => {
    const self = aside.current;
    if (!open || !self) return;
    openPanels.push(self);
    const escape = (event: globalThis.KeyboardEvent) => {
      const layer = (event.target as Element).closest?.('[data-layer]');
      const fromOtherLayer = layer && layer.getAttribute('data-layer') !== 'panel';
      if (event.key !== 'Escape' || event.defaultPrevented || fromOtherLayer) return;
      if (openPanels[openPanels.length - 1] !== self) return;
      event.preventDefault();
      latestOnEscape.current();
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      openPanels.splice(openPanels.indexOf(self), 1);
    };
  }, [open]);
  return createPortal(
    <aside
      ref={aside}
      aria-label={title}
      data-layer='panel'
      className={cn(
        'flex max-h-full min-h-0 flex-col font-text text-ink',
        entering &&
          'transition-[opacity,translate] duration-change ease-settle motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0',
      )}
    >
      {children}
    </aside>,
    host,
  );
}

function usePressBeside(box: HTMLElement | undefined, onPress: () => void) {
  const press = useEffectEvent(onPress);
  useEffect(() => {
    if (!box) return;
    const look = (event: MouseEvent) => {
      if (!event.composedPath().includes(box) && !isInNotices(event.target)) press();
    };
    document.addEventListener('click', look);
    return () => document.removeEventListener('click', look);
  }, [box]);
}

function useStepFocus(
  open: boolean,
  title: string,
  titleRef: RefObject<HTMLHeadingElement | null>,
  body: HTMLElement,
) {
  const pressed = useRef<StepOpener | null>(null);
  useEffect(() => {
    const remember = (event: Event) => {
      const control = (event.target as Element).closest<HTMLElement>(STEP_OPENER);
      if (control)
        pressed.current = {
          control,
          name: openerName(control),
          index: [...body.querySelectorAll(STEP_OPENER)].indexOf(control),
        };
    };
    const forget = () => (pressed.current = null);
    body.addEventListener('click', remember, true);
    document.addEventListener('click', forget);
    return () => {
      body.removeEventListener('click', remember, true);
      document.removeEventListener('click', forget);
    };
  }, [body]);
  const openedFrom = useRef(new Map<string, StepOpener>());
  const shown = useRef<string | null>(null);
  const steps = useRef<{title: string; opener: StepOpener | undefined}[]>([]);
  useEffect(() => {
    if (!open) {
      steps.current = [];
      shown.current = null;
      return;
    }
    if (shown.current === null || shown.current === title) {
      shown.current = title;
      return;
    }
    const earlier = steps.current.findIndex((step) => step.title === title);
    let target: HTMLElement | null = null;
    if (earlier >= 0) {
      target = findOpener(body, steps.current[earlier].opener);
      steps.current.length = earlier;
    } else {
      const opener = pressed.current ?? openedFrom.current.get(title);
      if (opener) openedFrom.current.set(title, opener);
      steps.current.push({title: shown.current, opener});
    }
    shown.current = title;
    const place = target ?? titleRef.current;
    place?.focus({preventScroll: true});
    const showPlace = () => void place?.scrollIntoView({block: 'nearest'});
    showPlace();
    // Base UI: scrolls a new list to its ticked option in the next frame.
    let frame = 0;
    queueMicrotask(() => (frame = requestAnimationFrame(showPlace)));
    return () => cancelAnimationFrame(frame);
  }, [open, title, titleRef, body]);
}

type StepOpener = {control: HTMLElement; name: string | null; index: number};

const openerName = ({dataset, textContent}: HTMLElement) => dataset.opens ?? textContent;

const findOpener = (body: HTMLElement, opener: StepOpener | undefined) => {
  if (!opener) return null;
  if (opener.control.isConnected) return opener.control;
  const controls = [...body.querySelectorAll<HTMLElement>(STEP_OPENER)];
  const inPlace = controls[opener.index];
  if (inPlace && openerName(inPlace) === opener.name) return inPlace;
  return controls.find((control) => openerName(control) === opener.name) ?? inPlace ?? null;
};
