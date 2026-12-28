import {Clock3, LoaderCircle} from 'lucide-react';
import {type ReactNode, use, useEffect} from 'react';

import {PageMessage} from '@/components/core/page-message';

import {PageStatus, usePageStatus} from './page-status';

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
  children,
}: {
  title: string;
  isLate?: boolean;
  children: ReactNode;
}) {
  const {waits, waitingHeading} = use(PageStatus)!;
  useEffect(() => waits(title), [waits, title]);
  return (
    <PageMessage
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
    />
  );
}
