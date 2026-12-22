import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';

export function CommitButton({
  children,
  action = 'save',
  busy,
  busyLabel = 'Saving…',
  disabled = false,
  status,
  failure,
  className,
  onClick,
}: {
  children: ReactNode;
  action?: 'save' | 'check';
  busy: boolean;
  busyLabel?: string;
  disabled?: boolean;
  status?: string | null;
  failure: string | null;
  className?: string;
  onClick: () => void;
}) {
  const offline = !useIsOnline() && !busy;
  return (
    <div className={cn('relative w-full', className)}>
      <Button
        className='w-full'
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled || offline}
        onClick={onClick}
      >
        {offline ? `Connect to the internet to ${action}` : children}
      </Button>
      <p role='status' className='sr-only'>
        {offline ? "You're offline. Connect to the internet to save this change." : status}
      </p>
      {failure && (
        <p role='alert' className='sr-only'>
          {failure}
        </p>
      )}
    </div>
  );
}
