import {Toast} from '@base-ui/react/toast';
import {CircleAlert, LoaderCircle, TriangleAlert, X} from 'lucide-react';
import {useEffect, useState, useSyncExternalStore} from 'react';

import {cn} from '@/utils/cn';

import {Button} from './button';
import {IconButton} from './icon-button';
import {type NoticeData, noticeManager} from './notice';
import {useLayerOpen} from './page-marks';

const NOTICE_TIMEOUT = 6000;

const ICONS = {
  plain: null,
  failure: <CircleAlert />,
  warning: <TriangleAlert />,
  waiting: <LoaderCircle className='motion-safe:animate-spin' />,
};

type ShownNotice = Toast.Root.ToastObject<NoticeData>;

const dataOf = (toast: ShownNotice) => toast.data!;

const isUrgent = ({kind, stays}: NoticeData) => kind !== 'plain' || stays;

export function Notices({aboveDock = false}: {aboveDock?: boolean}) {
  return (
    <Toast.Provider toastManager={noticeManager} timeout={0} limit={Infinity}>
      <Toast.Portal>
        <Toast.Viewport
          data-notices={aboveDock ? 'above-dock' : 'at-edge'}
          className='pointer-events-none fixed inset-x-3 bottom-[calc(var(--spacing-notice-lift)+env(safe-area-inset-bottom))] z-60 flex justify-center wide:inset-x-6.5 wide:justify-end'
        >
          <NoticeList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function NoticeList() {
  const {toasts, update, close} = Toast.useToastManager<NoticeData>();
  const isLayerOpen = useLayerOpen();
  const isPageHidden = usePageHidden();
  const [shown] = toasts
    .filter(
      (toast) => toast.transitionStatus !== 'ending' && (!isLayerOpen || isUrgent(dataOf(toast))),
    )
    .sort(
      (a, b) =>
        Number(dataOf(a).stays) - Number(dataOf(b).stays) || dataOf(b).raised - dataOf(a).raised,
    );

  const waitsUnseen = (toast: ShownNotice) =>
    toast !== shown &&
    (isLayerOpen || (isUrgent(dataOf(toast)) && shown !== undefined && isUrgent(dataOf(shown))));

  useEffect(() => {
    for (const toast of toasts) {
      let timeout = toast === shown ? NOTICE_TIMEOUT : toast.timeout;
      if (isPageHidden || dataOf(toast).stays || waitsUnseen(toast)) timeout = 0;
      if (timeout !== toast.timeout) update(toast.id, {timeout});
    }
  });

  return toasts.map((toast) => (
    <Notice
      key={toast.id}
      toast={toast}
      isShown={toast === shown}
      onAction={async (run) => {
        update(toast.id, {type: 'loading'});
        await run();
        close(toast.id);
      }}
    />
  ));
}

function Notice({
  toast,
  isShown,
  onAction,
}: {
  toast: ShownNotice;
  isShown: boolean;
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
      data-notice={kind}
      hidden={!isShown}
      inert={!isShown}
      role='group'
      aria-modal={undefined}
      className='pointer-events-auto flex max-w-notice min-w-0 items-center gap-3 rounded-notice bg-ink py-0.75 pr-1 pl-4 font-text text-notice text-paper shadow-notice focus-ring [--color-action:var(--color-action-inverse)] focus-inside'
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
      <div className='flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3'>
        <div
          key={raised}
          aria-live={said.isRepeat ? 'off' : politeness}
          className='mr-1.5 min-w-0 flex-1 basis-notice-text py-1.5 wrap-anywhere'
        >
          <Toast.Title render={<p />} />
          <Toast.Description className='text-message text-inverse-quiet' />
        </div>
        {action && (
          <Button
            variant='text'
            busy={toast.type === 'loading'}
            onClick={() => void onAction(action.run)}
          >
            {action.label}
          </Button>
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
