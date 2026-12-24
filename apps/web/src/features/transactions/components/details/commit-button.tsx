import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';

import {offlineReason} from '../../utils/details';

export function CommitButton({
  children,
  action = 'save',
  isRetry,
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
  isRetry: boolean;
  busy: boolean;
  busyLabel?: string;
  disabled?: boolean;
  status?: string | null;
  failure: string | null;
  className?: string;
  onClick: () => void;
}) {
  const offline = !useIsOnline() && !busy;
  const announced = () => {
    if (offline) return "You're offline. Connect to the internet to save this change.";
    return busy ? (status ?? busyLabel) : null;
  };
  return (
    <div className={cn('@container relative w-full', className)}>
      <Button
        className={cn(
          'w-full',
          (offline || isRetry) && 'px-2 text-button-long',
          offline && 'bg-surface text-ink-soft disabled:opacity-100',
        )}
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled || offline}
        onClick={onClick}
      >
        {offline ? offlineReason(action) : children}
      </Button>
      <p role='status' className='sr-only'>
        {announced()}
      </p>
      {failure && (
        <p role='alert' className='sr-only'>
          {failure}
        </p>
      )}
    </div>
  );
}
