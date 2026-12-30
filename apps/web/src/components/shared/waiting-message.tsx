import {Clock3, LoaderCircle} from 'lucide-react';
import type {ReactNode} from 'react';

import {OpenMessage} from '@/components/core/open-message';

import {PageStatus, usePageStatus, usePageWait} from './page-status';

export function WaitingPage({name, children}: {name: string; children: ReactNode}) {
  const {text, actions} = usePageStatus(name);
  return (
    <PageStatus value={actions}>
      {children}
      <p role='status' className='sr-only font-text'>
        {text}
      </p>
    </PageStatus>
  );
}

export function WaitingMessage({
  title,
  isLate = false,
  action,
  children,
}: {
  title: string;
  isLate?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const waitingHeading = usePageWait(title);
  return (
    <OpenMessage
      aria-label={title}
      icon={
        isLate ? (
          <Clock3 aria-hidden />
        ) : (
          <LoaderCircle aria-hidden className='motion-safe:animate-slow-spin' />
        )
      }
      title={title}
      titleRef={waitingHeading}
      detail={children}
      action={action}
    />
  );
}
