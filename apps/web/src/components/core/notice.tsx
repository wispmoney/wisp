import {Toast} from '@base-ui/react/toast';
import {X} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from './button';
import {IconButton} from './icon-button';

const NOTICE_TIMEOUT = 6000;

export function NoticeProvider({children}: {children: ReactNode}) {
  return (
    <Toast.Provider timeout={NOTICE_TIMEOUT} limit={1}>
      {children}
      <Toast.Portal>
        <Toast.Viewport
          data-notices
          className='fixed inset-x-3 bottom-[calc(var(--spacing-notice-lift)+env(safe-area-inset-bottom))] z-50 flex justify-center wide:inset-x-auto wide:right-6.5'
        >
          <Notices />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function Notices() {
  const {toasts} = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      data-notice
      className='flex max-w-full items-center gap-3 rounded-notice bg-ink py-0.75 pr-1 pl-4 font-text text-notice text-paper shadow-notice [--color-action:var(--color-action-inverse)] data-limited:hidden'
    >
      <Toast.Title className='mr-1.5 min-w-0 font-text' />
      <Toast.Action
        render={({children, ...props}) => (
          <Button variant='text' busy={toast.type === 'loading'} {...props}>
            {children}
          </Button>
        )}
      />
      <Toast.Close render={<IconButton variant='inverse' label='Close' icon={<X />} />} />
    </Toast.Root>
  ));
}
