import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {useIsOnline} from '@/hooks/use-connection';
import {cn} from '@/utils/cn';
import {offlineReason} from '@/utils/offline-reason';

const CONNECT_TO = {
  save: 'save this change',
  check: 'check whether this change was saved',
  send: 'send the link',
  export: 'export your data',
  delete: 'delete your Wisp account',
  create: 'create an access token',
} as const;

export function CommitButton({
  children,
  action = 'save',
  busy,
  busyLabel = 'Saving…',
  disabled = false,
  locked,
  status,
  failure,
  negative = false,
  type,
  className,
  onClick,
}: {
  children: ReactNode;
  action?: keyof typeof CONNECT_TO;
  busy: boolean;
  busyLabel?: string;
  disabled?: boolean;
  locked?: boolean;
  status?: string | null;
  failure: string | null;
  negative?: boolean;
  type?: 'submit';
  className?: string;
  onClick?: () => void;
}) {
  const offline = !useIsOnline() && !busy;
  const announced = () => {
    if (offline) return `You're offline. Connect to the internet to ${CONNECT_TO[action]}.`;
    return busy ? (status ?? busyLabel) : null;
  };
  return (
    <div className={cn('@container relative w-full', className)}>
      <Button
        type={type}
        variant={negative ? 'negative' : 'primary'}
        labelLook='long'
        whyOff={offline ? offlineReason(action) : undefined}
        busy={busy}
        busyLabel={busyLabel}
        disabled={disabled}
        locked={locked}
        onClick={onClick}
      >
        {children}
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
