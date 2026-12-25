import {Toast} from '@base-ui/react/toast';
import {CircleAlert, LoaderCircle, TriangleAlert, X} from 'lucide-react';
import {type CSSProperties, useEffect, useState, useSyncExternalStore} from 'react';

import {useSpaceBelowView} from '@/hooks/use-height-above-keyboard';
import {cn} from '@/utils/cn';

import {Button} from './button';
import {IconButton} from './icon-button';
import {type NoticeData, isInNotices, isReplaced, noticeManager, rememberPress} from './notice';
import {useLayerOpen} from './page-marks';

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
  useEffect(keepFocusInNotices, []);

  return (
    <Toast.Provider toastManager={noticeManager} timeout={0} limit={Infinity}>
      <Toast.Portal>
        <Toast.Viewport
          onPointerDownCapture={rememberPress}
          data-notices={aboveDock ? 'above-dock' : 'at-edge'}
          className='pointer-events-auto fixed inset-x-3 bottom-[calc(var(--spacing-notice-lift)+env(safe-area-inset-bottom))] z-60 mx-auto w-fit max-w-notice rounded-notice focus-ring focus-outside wide:inset-x-6.5 wide:mr-0 wide:in-[:root:has([data-roomy=side])]:mr-wide-layer'
          style={
            spaceBelow === null
              ? undefined
              : ({
                  '--spacing-notice-lift': `calc(${spaceBelow}px + var(--spacing-dock-gap))`,
                } as CSSProperties)
          }
        >
          <NoticeList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

// Radix: while an open dialog traps focus, its focus guards are on the page, and it takes back focus that leaves it.
const FOCUS_TRAP = '[data-radix-focus-guard]';

function keepFocusInNotices() {
  const page = document.documentElement;
  const stop = (event: FocusEvent) => {
    const gains = event.type === 'focusin' ? event.target : event.relatedTarget;
    if (isInNotices(gains) && document.querySelector(FOCUS_TRAP)) event.stopPropagation();
  };
  page.addEventListener('focusin', stop);
  page.addEventListener('focusout', stop);
  return () => {
    page.removeEventListener('focusin', stop);
    page.removeEventListener('focusout', stop);
  };
}

function NoticeList() {
  const {toasts, update, close} = Toast.useToastManager<NoticeData>();
  const isLayerOpen = useLayerOpen();
  const isPageHidden = usePageHidden();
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

  const waitsUnseen = (toast: ShownNotice) =>
    toast !== current && (isLayerOpen || mustBeRead(dataOf(toast)));

  useEffect(() => {
    for (const toast of toasts) {
      let timeout = toast === current ? timeoutOf(dataOf(toast)) : toast.timeout;
      if (isPageHidden || dataOf(toast).stays || waitsUnseen(toast)) timeout = 0;
      if (timeout !== toast.timeout) update(toast.id, {timeout});
    }
  });

  return toasts.map((toast) => (
    <Notice
      key={toast.id}
      toast={toast}
      isShown={toast === shown}
      fadesIn={toast.id === view?.id && view.fadesIn}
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
  onAction,
}: {
  toast: ShownNotice;
  isShown: boolean;
  fadesIn: boolean;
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
        fadesIn && 'starting:translate-y-2 starting:opacity-0',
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
          className='mr-1.5 max-w-max min-w-0 flex-1 basis-notice-text py-1.5 wrap-anywhere'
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
