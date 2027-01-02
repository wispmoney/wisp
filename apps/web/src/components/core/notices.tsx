import {Toast} from '@base-ui/react/toast';
import {CircleAlert, LoaderCircle, TriangleAlert, X} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {useSpaceBelowView} from '@/hooks/use-height-above-keyboard';
import {cn} from '@/utils/cn';

import {Button} from './button';
import {IconButton} from './icon-button';
import {type NoticeData, isReplaced, noticeManager} from './notice';
import {placesNoticesOver} from './notice-over-layer';
import {useOpenLayers} from './page-marks';
import {useWide} from './use-wide';

const PLAIN_TIMEOUT = 4000;
const MUST_BE_READ_TIMEOUT = 6000;

const ICONS = {
  plain: null,
  failure: <CircleAlert />,
  warning: <TriangleAlert />,
  waiting: <LoaderCircle className='motion-safe:animate-spin' />,
};

type ShownNotice = Toast.Root.ToastObject<NoticeData>;

const dataOf = (toast: ShownNotice) => toast.data!;

const isUrgent = ({kind, stays}: NoticeData) => kind !== 'plain' || stays;

const mustBeRead = (data: NoticeData) => isUrgent(data) || data.action !== undefined;

const timeoutOf = (data: NoticeData) => (mustBeRead(data) ? MUST_BE_READ_TIMEOUT : PLAIN_TIMEOUT);

export function Notices({aboveDock = false}: {aboveDock?: boolean}) {
  const spaceBelow = useSpaceBelowView();
  const viewport = useRef<HTMLDivElement>(null);

  return (
    <Toast.Provider toastManager={noticeManager} timeout={0} limit={Infinity}>
      <Toast.Portal>
        <Toast.Viewport
          ref={viewport}
          data-notices={aboveDock ? 'above-dock' : 'at-edge'}
          className='max-w-notice pointer-events-auto fixed inset-x-3 bottom-[var(--notice-over-layer,calc(var(--spacing-notice-lift)+env(safe-area-inset-bottom)))] z-60 mx-auto mt-[max(env(safe-area-inset-top),var(--spacing-dock-gap),var(--spacing-demo-strip))] w-fit rounded-notice focus-ring focus-outside data-waits-for-room:invisible wide:inset-x-6.5 wide:mr-0'
          style={
            spaceBelow === null
              ? undefined
              : ({
                  '--spacing-notice-lift': `calc(${spaceBelow}px + var(--spacing-dock-gap))`,
                } as CSSProperties)
          }
        >
          <NoticeList viewport={viewport} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function NoticeList({viewport}: {viewport: RefObject<HTMLElement | null>}) {
  const {toasts, update, close} = Toast.useToastManager<NoticeData>();
  const layers = useOpenLayers();
  const isLayerOpen = layers.length > 0;
  const spaceBelow = useSpaceBelowView();
  const isOverLayer = !useWide() && isLayerOpen;
  const isPageHidden = usePageHidden();
  const [hasRoom, setHasRoom] = useState(true);
  const [current] = toasts
    .filter(
      (toast) => toast.transitionStatus !== 'ending' && (!isLayerOpen || isUrgent(dataOf(toast))),
    )
    .sort(
      (a, b) =>
        Number(dataOf(a).stays) - Number(dataOf(b).stays) || dataOf(b).raised - dataOf(a).raised,
    );

  const [view, setView] = useState<{id: string; fadesIn: boolean} | null>(null);
  const leaving = toasts.find(
    ({id, transitionStatus}) => id === view?.id && transitionStatus === 'ending',
  );
  const shown = current ?? leaving;
  if (shown?.id !== view?.id) setView(shown ? {id: shown.id, fadesIn: view === null} : null);

  const isAnyShown = shown !== undefined;
  useLayoutEffect(() => {
    if (isOverLayer && isAnyShown) return placesNoticesOver(viewport.current!, layers, setHasRoom);
  }, [layers, isOverLayer, isAnyShown, spaceBelow, viewport]);

  const waitsUnseen = (toast: ShownNotice) =>
    toast !== current && (isLayerOpen || mustBeRead(dataOf(toast)));

  useEffect(() => {
    for (const toast of toasts) {
      let timeout = toast === current ? timeoutOf(dataOf(toast)) : toast.timeout;
      if (isPageHidden || !hasRoom || dataOf(toast).stays || waitsUnseen(toast)) timeout = 0;
      if (timeout !== toast.timeout) update(toast.id, {timeout});
    }
  });

  return toasts.map((toast) => (
    <Notice
      key={toast.id}
      toast={toast}
      isShown={toast === shown}
      fadesIn={toast.id === view?.id && view.fadesIn}
      isOverLayer={isOverLayer}
      onAction={async (run) => {
        const {raised} = dataOf(toast);
        update(toast.id, {type: 'loading'});
        try {
          await run();
        } finally {
          if (!isReplaced(toast.id, raised)) close(toast.id);
        }
      }}
    />
  ));
}

function Notice({
  toast,
  isShown,
  fadesIn,
  isOverLayer,
  onAction,
}: {
  toast: ShownNotice;
  isShown: boolean;
  fadesIn: boolean;
  isOverLayer: boolean;
  onAction: (run: () => unknown) => Promise<void>;
}) {
  const {kind, action, raised} = dataOf(toast);
  const [said, setSaid] = useState({raised, isShown, isRepeat: false});
  if (said.raised !== raised) setSaid({raised, isShown, isRepeat: false});
  else if (said.isShown !== isShown)
    setSaid({raised, isShown, isRepeat: said.isRepeat || said.isShown});
  const politeness = kind === 'failure' ? 'assertive' : 'polite';

  return (
    <Toast.Root
      toast={toast}
      swipeDirection={['left', 'right', 'down']}
      data-notice={kind}
      hidden={!isShown}
      inert={!isShown}
      role='group'
      aria-modal={undefined}
      className={cn(
        'flex min-w-0 notice-motion items-center gap-3 rounded-notice bg-ink py-0.75 pr-1 pl-4 font-text text-notice text-paper shadow-notice focus-ring [--color-action:var(--color-action-inverse)] focus-inside data-swiping:select-none forced-colors:border forced-colors:border-forced-edge',
        fadesIn && 'starting:opacity-0',
        fadesIn && !isOverLayer && 'starting:translate-y-2',
      )}
    >
      {ICONS[kind] && (
        <span
          aria-hidden
          className={cn(
            'grid shrink-0 [&_svg]:size-notice-glyph [&_svg]:icon-stroke',
            kind !== 'waiting' && 'text-negative-inverse',
          )}
        >
          {ICONS[kind]}
        </span>
      )}
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3'>
        <div
          key={raised}
          aria-live={said.isRepeat ? 'off' : politeness}
          className='mr-1.5 max-w-max min-w-0 flex-1 basis-notice-text py-1.5 wrap-anywhere in-data-waits-for-room:pointer-events-none in-data-waits-for-room:visible in-data-waits-for-room:opacity-0'
        >
          <Toast.Title render={<p />} />
          <Toast.Description className='text-message text-inverse-quiet' />
        </div>
        {action && (
          <div className='ml-auto'>
            <Button
              variant='text'
              busy={toast.type === 'loading'}
              onClick={() => void onAction(action.run)}
            >
              {action.label}
            </Button>
          </div>
        )}
      </div>
      <Toast.Close
        aria-hidden={undefined}
        render={<IconButton variant='inverse' label='Close' icon={<X />} />}
      />
    </Toast.Root>
  );
}

function usePageHidden() {
  return useSyncExternalStore(
    (onChange) => {
      document.addEventListener('visibilitychange', onChange);
      return () => document.removeEventListener('visibilitychange', onChange);
    },
    () => document.hidden,
  );
}
