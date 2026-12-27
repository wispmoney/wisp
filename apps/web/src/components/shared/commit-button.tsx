import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';
import {type OfflineAction, offlineReason} from '@/utils/offline-reason';

export function CommitButton({
  children,
  action = 'save',
  busy,
  busyLabel = 'Saving…',
  disabled = false,
  status,
  failure,
  negative = false,
  type,
  className,
  onClick,
}: {
  children: ReactNode;
  action?: OfflineAction;
  busy: boolean;
  busyLabel?: string;
  disabled?: boolean;
  status?: string | null;
  failure: string | null;
  negative?: boolean;
  type?: 'submit';
  className?: string;
  onClick?: () => void;
}) {
  const offline = !useIsOnline() && !busy;
  const announced = () => {
    if (offline) return "You're offline. Connect to the internet to save this change.";
    return busy ? (status ?? busyLabel) : null;
  };
  return (
    <div className={cn('@container relative w-full', className)}>
      <Button
        type={type}
        variant={negative ? 'negative' : 'primary'}
        labelLook={offline ? 'why-off' : 'long'}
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
