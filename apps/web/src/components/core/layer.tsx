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
  useMemo,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';

import {cn} from '@/utils/cn';
import {guardsOpened} from '@/utils/double-press';
import {isHeldKey} from '@/utils/is-held-key';
import {canTakeFocusBack, hasFocusMovedOn} from '@/utils/is-shown';

import {IconButton} from './icon-button';
import {IntroPlaceContext} from './layer-intro-place';
import {announceMovedContent} from './moved-content';
import {ignoresNotices, isInNotices} from './notice';
import {marksLayerOpen} from './page-marks';
import {SCREEN_EDGE_GAP, popoverFrame} from './popup';
import {PopupContent} from './popup-content';
import {ScrollArea} from './scroll-area';
import {KEEPS_SIDE, usePopupPlace, useSheetFit} from './use-popup-place';
import {useStepFocus} from './use-step-focus';
import {useStepSlide} from './use-step-slide';
import {useWide} from './use-wide';

type Presentation = 'sheet' | 'popover' | 'panel' | 'dialog';

type Opener = HTMLElement | null;

export type LayerProps = {
  open: boolean;
  alreadyOpen?: boolean;
  title: string;
  stepId?: string;
  onClose: () => void;
  onBack?: () => void;
  opener: Opener | (() => Opener);
  field?: HTMLElement | null;
  returnTo?: () => Opener | false;
  panel?: HTMLElement | null;
  above?: boolean;
  startsAtOpener?: boolean;
  tall?: boolean;
  roomy?: boolean;
  fillsPhone?: boolean;
  centred?: boolean;
  locked?: boolean;
  showsOnce?: boolean;
  keepsPlace?: boolean;
  progress?: number;
  onClosed?: () => void;
  action?: ReactNode;
  search?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
};

const FOCUS_TRAP = '[role="dialog"]:not([data-layer])';

const openerOf = (opener: LayerProps['opener']) =>
  typeof opener === 'function' ? opener() : opener;

function seenBox(opener: HTMLElement, isFromStart: boolean) {
  const {x, y, width, height} = opener.getBoundingClientRect();
  const bleed = isFromStart ? Math.max(0, -parseFloat(getComputedStyle(opener).marginLeft)) : 0;
  return new DOMRect(x + bleed, y, width - bleed, height);
}

const MEANT_TO_CLOSE = new Set(['close-press', 'escape-key']);

type ChangeDetails = {reason: string; event: Event; cancel: () => void};

const openPanels: HTMLElement[] = [];

const HEADER: Record<Presentation, string> = {
  sheet: 'min-h-sheet-header justify-center [--lid-gap:var(--spacing-search-gap)]',
  popover: 'mt-1.5 min-h-popover-header justify-center [--lid-gap:var(--spacing-search-gap)]',
  panel: 'min-h-panel-header gap-3 [--lid-gap:--spacing(2.5)]',
  dialog: 'mt-2 min-h-sheet-header justify-center [--lid-gap:var(--spacing-search-gap)]',
};

const OVER_INTRO: Record<Presentation, string> = {
  sheet: 'over-intro [--title-bar:var(--spacing-sheet-header)]',
  popover: 'over-intro [--title-bar:var(--spacing-popover-header)]',
  panel: '',
  dialog: 'over-intro [--title-bar:var(--spacing-sheet-header)]',
};

const BLEED: Record<Presentation, {area: string; content: string; whole: string}> = {
  sheet: {area: '-mx-edge', content: 'px-edge', whole: '[--popup-bleed:var(--spacing-edge)]'},
  popover: {area: '-mx-4.5', content: 'px-4.5', whole: '[--popup-bleed:--spacing(4.5)]'},
  panel: {area: '-mx-3', content: 'px-3', whole: '[--popup-bleed:--spacing(3)]'},
  dialog: {area: '-mx-6', content: 'px-6', whole: '[--popup-bleed:--spacing(6)]'},
};

function Body({
  title,
  content,
  onAttached,
  presentation,
  tall,
  keepsPlace,
}: {
  title: string;
  content: HTMLElement;
  onAttached: () => void;
  presentation: Presentation;
  tall: boolean;
  keepsPlace: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.append(content);
    announceMovedContent();
    onAttached();
    return () => content.remove();
  }, [content, onAttached]);
  return (
    <ScrollArea
      data-popup-body
      data-side-scroller={keepsPlace ? '' : undefined}
      label={title}
      className={cn(
        'under-lid min-h-0 flex-1 rounded-focus whole:flex-none',
        tall && presentation !== 'panel' && 'layer-view',
        BLEED[presentation].area,
      )}
      viewportClassName='lid-room whole:overscroll-auto'
    >
      <div ref={host} className={cn('overflow-x-clip pb-2', BLEED[presentation].content)} />
    </ScrollArea>
  );
}

type HeaderProps = {
  presentation: Presentation;
  title: string;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  titleId?: string;
  introId?: string;
  hasIntro?: boolean;
  decorative?: boolean;
  onBack?: () => void;
  onClose: () => void;
  locked?: boolean;
  action?: ReactNode;
  search?: ReactNode;
  headerRef?: RefObject<HTMLElement | null>;
};

export function LayerHeader({
  presentation,
  title,
  titleRef,
  titleId,
  introId,
  hasIntro = false,
  decorative = false,
  onBack,
  onClose,
  locked = false,
  action,
  search,
  headerRef,
}: HeaderProps) {
  const centred = presentation !== 'panel';
  const isFull = centred && Boolean(onBack && action);
  const isPinned = centred && !isFull && !search;
  const close = (
    <IconButton
      variant='soft'
      label='Close'
      icon={<X />}
      locked={locked}
      tabIndex={decorative ? -1 : undefined}
      className={cn(isPinned && 'absolute right-0')}
    />
  );
  const closeButton =
    presentation === 'popover' && !decorative ? (
      <Popover.Close render={close} />
    ) : (
      <IconButton {...close.props} onClick={onClose} />
    );
  if (search)
    return (
      <header
        ref={headerRef}
        className={cn(
          'flex shrink-0 items-center gap-2.5 [--lid-past:var(--spacing-past-pinned)]',
          'scroll-lid-paper',
          HEADER.dialog,
        )}
      >
        <span className='min-w-0 flex-1'>{search}</span>
        {closeButton}
      </header>
    );
  return (
    <header
      aria-hidden={decorative || undefined}
      className={cn(
        '@container/header flex shrink-0 items-center [--lid-past:var(--spacing-past-pinned)]',
        'scroll-lid-paper',
        HEADER[presentation],
        hasIntro && centred && 'min-h-0 pt-(--bar-above) pb-0.5',
        isFull && 'grid grid-cols-[minmax(min-content,1fr)_auto_minmax(min-content,1fr)] gap-x-1',
      )}
    >
      {onBack && (
        <IconButton
          variant='soft'
          label='Back'
          icon={<ArrowLeft />}
          locked={locked}
          onClick={onBack}
          className={cn(isPinned ? 'absolute left-0' : isFull && 'justify-self-start')}
        />
      )}
      <h2
        ref={titleRef}
        id={titleId}
        aria-describedby={introId}
        tabIndex={-1}
        className={cn(
          'min-w-0 font-text text-balance wrap-anywhere text-ink outline-none',
          presentation === 'panel'
            ? 'flex-1 text-panel-title'
            : [
                'text-center text-sheet-title',
                !isFull && 'px-[calc(var(--spacing-layer-button)+--spacing(1))]',
              ],
        )}
      >
        {title}
      </h2>
      {isFull ? (
        <span className='flex items-center justify-end gap-1'>
          {action}
          {closeButton}
        </span>
      ) : (
        <>
          {action && (
            <span className={cn('flex shrink-0', centred ? 'absolute left-0' : '-mr-0.5')}>
              {action}
            </span>
          )}
          {closeButton}
        </>
      )}
    </header>
  );
}

function Progress({value, className}: {value: number; className: string}) {
  return (
    <div
      aria-hidden
      data-progress
      className={cn(
        'pointer-events-none scroll-lid-paper h-0.5 shrink-0 overflow-hidden bg-rule',
        className,
      )}
    >
      <div
        className='h-full origin-left bg-action transition-transform duration-enter ease-settle motion-reduce:transition-none'
        style={{transform: `scaleX(${value})`}}
      />
    </div>
  );
}

const FOOT_AS_SIDES: Record<Presentation, string> = {
  sheet:
    '[--foot-room:calc(var(--spacing-edge)+env(safe-area-inset-bottom)-max(env(safe-area-inset-bottom),var(--spacing-sheet-foot)))]',
  popover: '[--foot-room:--spacing(0.5)]',
  panel: '[--foot-room:0px]',
  dialog: '[--foot-room:--spacing(4)]',
};

function Footer({presentation, children}: {presentation: Presentation; children: ReactNode}) {
  return (
    <footer
      data-layer-buttons
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-rule pt-3 has-data-above-button:pt-2',
        'has-[>[data-late-foot]:empty]:border-transparent',
        'has-data-[variant=negative]:pb-(--foot-room) has-data-[variant=primary]:pb-(--foot-room)',
        FOOT_AS_SIDES[presentation],
      )}
    >
      {children}
    </footer>
  );
}

export function Layer({
  open,
  alreadyOpen = false,
  title,
  stepId,
  onClose,
  onBack,
  opener,
  field,
  returnTo,
  panel,
  above = false,
  startsAtOpener = false,
  tall = false,
  roomy = false,
  fillsPhone = false,
  centred = false,
  locked = false,
  showsOnce = false,
  keepsPlace = false,
  progress,
  onClosed,
  action,
  search,
  footer,
  children,
}: LayerProps) {
  const wide = useWide();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const headerRef = useRef<HTMLElement>(null);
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
  const [introId, setIntroId] = useState<string>();
  const [firstTitle, setFirstTitle] = useState(title);
  if (!open && firstTitle !== title) setFirstTitle(title);
  useStepFocus(open, title, titleRef, bodyNode, stepId);

  let presentation: Presentation = 'sheet';
  if (search || (wide && (centred || (tall && panel === undefined)))) presentation = 'dialog';
  else if (wide) presentation = panel === undefined ? 'popover' : 'panel';
  useStepSlide(bodyNode, attached && presentation === 'sheet');
  const introPlace = useMemo(
    () => ({centred: presentation !== 'panel', describe: setIntroId}),
    [presentation],
  );
  const returnFocus = () => {
    if (hasFocusMovedOn(bodyNode)) return false;
    const wanted = returnTo?.();
    if (wanted === false) return false;
    const target = wanted ?? openerOf(opener);
    return canTakeFocusBack(target) ? target : true;
  };
  const titleUnlessFocused = () => (bodyNode.querySelector(':focus') ? false : titleRef.current);
  const container = openerOf(opener)?.closest<HTMLElement>(FOCUS_TRAP) ?? undefined;
  const openerBox = useRef<DOMRect | undefined>(undefined);
  const anchor = {
    contextElement: openerOf(opener) ?? undefined,
    getBoundingClientRect: () => {
      const target = field ?? openerOf(opener);
      if (open && target?.isConnected) openerBox.current = seenBox(target, startsAtOpener);
      return openerBox.current ?? new DOMRect();
    },
  };
  const change = ignoresNotices((next: boolean, details: ChangeDetails) => {
    if (next) return;
    if (isHeldKey(details.event)) return details.cancel();
    if (locked || (showsOnce && !MEANT_TO_CLOSE.has(details.reason))) return details.cancel();
    const pressesOutside = presentation === 'popover' && details.reason === 'outside-press';
    const ownButton = pressesOutside ? openerOf(opener) : null;
    if (isWithin(ownButton, details.event)) details.cancel();
    else if (onBack && details.reason !== 'close-press' && !isOver(ownButton, details.event)) {
      details.cancel();
      onBack();
    } else onClose();
  });
  usePressBeside(popupOpen && presentation === 'sheet' ? container : undefined, onBack ?? onClose);
  usePressOnOpener(popupOpen && presentation === 'popover', opener, onClose);
  const besideOpener = startsAtOpener ? 'start' : 'end';
  const popoverAlign = above ? 'center' : besideOpener;
  const popover = usePopupPlace(popupOpen, field ?? openerOf(opener), above ? 'top' : 'bottom');
  const sheet = useSheetFit();
  const fits = {popover, sheet: footer ? sheet : undefined, panel: undefined, dialog: undefined};
  const fit = fits[presentation];
  const settled = (isOpen: boolean) => {
    if (isOpen) return;
    detach();
    onClosed?.();
  };

  const header = (
    <LayerHeader
      presentation={presentation}
      title={title}
      titleRef={titleRef}
      introId={title === firstTitle ? undefined : introId}
      hasIntro={introId !== undefined}
      onBack={onBack}
      onClose={onClose}
      locked={locked}
      action={action}
      search={search}
      headerRef={headerRef}
    />
  );
  const content = (
    <PopupContent
      whole={fit?.whole ?? false}
      onParts={attached ? fit?.onParts : undefined}
      className={cn(BLEED[presentation].whole, introId !== undefined && OVER_INTRO[presentation])}
    >
      {header}
      {progress !== undefined && <Progress value={progress} className={BLEED[presentation].area} />}
      <Body
        title={title}
        content={bodyNode}
        onAttached={attach}
        presentation={presentation}
        tall={tall}
        keepsPlace={keepsPlace}
      />
      {footer && <Footer presentation={presentation}>{footer}</Footer>}
    </PopupContent>
  );

  return (
    <>
      <ClosedFirst onRendered={allowOpening} />
      {attached &&
        createPortal(
          <IntroPlaceContext value={introPlace}>{children}</IntroPlaceContext>,
          bodyNode,
        )}
      {presentation === 'sheet' && (
        <Drawer.Root open={popupOpen} onOpenChange={change} onOpenChangeComplete={settled}>
          <Drawer.VirtualKeyboardProvider>
            <Drawer.Portal container={container} className={container && 'absolute'}>
              <Drawer.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
              <Drawer.Viewport className='fixed inset-0 z-40 flex items-end justify-center'>
                <Drawer.Popup
                  initialFocus={titleUnlessFocused}
                  finalFocus={returnFocus}
                  aria-labelledby={undefined}
                  aria-label={title}
                  aria-describedby={introId}
                  ref={marksLayerOpen}
                  data-layer='sheet'
                  className={cn(
                    'relative flex w-full max-w-sheet flex-col overflow-clip rounded-t-sheet bg-paper font-text text-ink shadow-float outline-none',
                    'px-edge pt-3.5 pb-[max(env(safe-area-inset-bottom),var(--spacing-sheet-foot))]',
                    'sheet-height',
                    tall && 'h-dvh',
                    fillsPhone && 'h-(--sheet-most)',
                    'slides-between-steps',
                    'transition-transform duration-enter ease-settle',
                    'data-ending-style:translate-y-full data-swiping:transition-none motion-safe:data-starting-style:translate-y-full',
                    'before:absolute before:top-2 before:left-[calc(50%-var(--spacing-handle-width)/2)] before:h-handle-height before:w-handle-width before:rounded-full before:bg-handle forced-colors:before:bg-forced-edge',
                    'forced-edge',
                  )}
                >
                  {content}
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          </Drawer.VirtualKeyboardProvider>
        </Drawer.Root>
      )}
      {presentation === 'dialog' && (
        <Dialog.Root open={popupOpen} onOpenChange={change} onOpenChangeComplete={settled}>
          <Dialog.Portal>
            <Dialog.Backdrop className='shade z-40 transition-opacity duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0' />
            <Dialog.Popup
              initialFocus={
                search ? () => headerRef.current!.querySelector('input') : titleUnlessFocused
              }
              finalFocus={returnFocus}
              aria-label={title}
              aria-describedby={introId}
              ref={marksLayerOpen}
              data-layer='dialog'
              className={cn(
                'fixed left-1/2 z-40 flex w-tall-dialog -translate-x-1/2 flex-col overflow-clip rounded-popover border border-rule bg-paper px-6 pt-2 pb-2 font-text text-ink shadow-lift outline-none',
                'transition-[opacity,translate] duration-enter ease-settle data-ending-style:opacity-0 motion-safe:data-starting-style:opacity-0',
                search ? 'top-search-top h-search-height' : 'top-1/2',
                !search && (fillsPhone ? 'keeps-dialog-top' : '-translate-y-1/2'),
                !search &&
                  (tall
                    ? 'h-tall-dialog-height'
                    : 'max-h-tall-dialog-height has-data-fills:h-tall-dialog-height'),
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
              anchor={anchor}
              side={popover.side}
              collisionAvoidance={KEEPS_SIDE}
              align={popoverAlign}
              sideOffset={popover.gap}
              collisionPadding={SCREEN_EDGE_GAP}
              positionMethod='fixed'
              className='z-40'
            >
              <Popover.Popup
                initialFocus={titleUnlessFocused}
                finalFocus={returnFocus}
                aria-label={title}
                aria-describedby={introId}
                ref={marksLayerOpen}
                data-layer='popover'
                className={cn(
                  popoverFrame({asWideAsAnchor: Boolean(field)}),
                  roomy && 'w-tall-dialog',
                )}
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
          introId={introId}
          titleRef={titleRef}
          host={panel}
          returnTo={opener}
          onEscape={() => (onBack ?? onClose)()}
          onClosed={() => settled(false)}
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
  introId,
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
  introId: string | undefined;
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
    if (canTakeFocusBack(target)) target.focus({preventScroll: true});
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
    guardsOpened(self);
    openPanels.push(self);
    const escape = (event: globalThis.KeyboardEvent) => {
      const layer = (event.target as Element).closest?.('[data-layer]');
      const fromOtherLayer = layer && layer.getAttribute('data-layer') !== 'panel';
      if (event.key !== 'Escape' || isHeldKey(event) || event.defaultPrevented || fromOtherLayer)
        return;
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
      aria-describedby={introId}
      data-layer='panel'
      className={cn(
        'flex max-h-full min-h-0 flex-col font-text text-ink has-data-fills:flex-1',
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

const isWithin = (element: Opener, event: Event) =>
  element !== null && event.composedPath().includes(element);

function isOver(element: Opener, event: Event) {
  if (!element || !(event instanceof MouseEvent)) return false;
  const {left, right, top, bottom} = element.getBoundingClientRect();
  const {clientX: x, clientY: y} = event;
  return x >= left && x <= right && y >= top && y <= bottom;
}

function usePressOnOpener(open: boolean, opener: LayerProps['opener'], onPress: () => void) {
  const look = useEffectEvent((event: MouseEvent) => {
    if (!isWithin(openerOf(opener), event)) return;
    event.preventDefault();
    event.stopPropagation();
    onPress();
  });
  useEffect(() => {
    if (!open) return;
    const press = (event: MouseEvent) => look(event);
    document.addEventListener('click', press, true);
    return () => document.removeEventListener('click', press, true);
  }, [open]);
}
