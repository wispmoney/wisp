import type {Session} from '@wisp/contracts';
import {differenceInMinutes, formatDistanceToNowStrict} from 'date-fns';
import {CircleAlert} from 'lucide-react';
import {type RefObject, createElement, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {PendingLabel} from '@/components/shared/pending-label';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {ACCOUNT_TILE} from '@/features/banking/components/account-tiles';
import {useLogOut} from '@/hooks/use-logout';
import {wasToasted} from '@/utils/api';

import {useRevokeSession} from '../../api/use-revoke-session';
import {formatMoment} from '../../utils/format-settings-date';
import {getSessionIcon} from '../../utils/get-session-icon';
import {DetailHeader, DetailRow, DetailRows} from '../detail-sheet';

const LOG_OUT_FAILED = "Couldn't log out the device. Try again.";

/** When a session was last used, rounded: under five minutes is now. */
const lastActive = (lastSeenAt: string) =>
  differenceInMinutes(new Date(), new Date(lastSeenAt)) < 5
    ? 'Active now'
    : `Active ${formatDistanceToNowStrict(new Date(lastSeenAt), {addSuffix: true})}`;

function SessionStatus({session}: {session: Session}) {
  return session.isCurrent ? (
    <span className='font-medium text-success'>
      <span
        aria-hidden='true'
        className='mr-1.5 inline-block size-1.5 rounded-full bg-success align-middle'
      />
      This device
    </span>
  ) : (
    <span title={formatMoment(session.lastSeenAt)}>{lastActive(session.lastSeenAt)}</span>
  );
}

/** A logged-in device in the transaction-row shape; Log out asks first, over Settings, showing which device it is. */
export function SessionCard({session}: {session: Session}) {
  const icon = (className: string) =>
    createElement(getSessionIcon(session), {className, 'aria-hidden': true});
  // Read when a logout fails: the confirmation may have started closing, and still be animating out, by then.
  const openRef = useRef(false);
  // Leaving the page takes the confirmation with it without closing it.
  useEffect(
    () => () => {
      openRef.current = false;
    },
    [],
  );
  // Kept here, above the confirmation, so one reopened while a logout runs shows it running and how it ended.
  const logOut = useLogOutSession(session, openRef);

  return (
    <li
      className='flex min-h-14 flex-wrap items-center gap-x-3 border-b border-border/60 py-2'
      data-testid='session-card'
      data-current-session={session.isCurrent}
    >
      <span aria-hidden='true' className={ACCOUNT_TILE}>
        {icon('size-4')}
      </span>
      <span className='min-w-36 flex-1'>
        <span className='block text-body wrap-anywhere'>{session.name}</span>
        <span className='block text-body-small wrap-anywhere text-muted-foreground'>
          {session.location && (
            <>
              {session.location}
              <span aria-hidden='true'> · </span>
            </>
          )}
          <SessionStatus session={session} />
        </span>
      </span>
      <ResponsiveDialog onOpenChange={(open) => (openRef.current = open)}>
        <ResponsiveDialogTrigger asChild>
          <TextAction
            className='-mr-2 ml-auto shrink-0'
            aria-label={`Log out ${session.name}`}
            data-testid='log-out-session-button'
          >
            Log out
          </TextAction>
        </ResponsiveDialogTrigger>
        <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
          <DetailHeader
            icon={icon('size-5 shrink-0')}
            title={session.isCurrent ? 'Log out this device?' : `Log out ${session.name}?`}
            status={<SessionStatus session={session} />}
          />
          <ResponsiveDialogBody>
            <DetailRows>
              {session.location && <DetailRow label='Location'>{session.location}</DetailRow>}
              <DetailRow label='IP address'>
                <span className='font-mono'>{session.ip}</span>
              </DetailRow>
              <DetailRow label='Logged in'>{formatMoment(session.createdAt)}</DetailRow>
              {!session.isCurrent && (
                <DetailRow label='Last active'>{formatMoment(session.lastSeenAt)}</DetailRow>
              )}
            </DetailRows>
          </ResponsiveDialogBody>
          {session.isCurrent ? <LogOutThisDevice /> : <LogOutSession {...logOut} />}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </li>
  );
}

function ConfirmFooter({
  isPending,
  onConfirm,
  label,
  testId,
}: {
  isPending: boolean;
  onConfirm: () => void;
  label: string;
  testId: string;
}) {
  return (
    <ResponsiveDialogFooter className='flex gap-4'>
      <Button
        variant='destructive'
        disabled={isPending}
        className='order-1 md:order-2'
        onClick={onConfirm}
        data-testid={testId}
      >
        {isPending ? <PendingLabel>Logging out…</PendingLabel> : label}
      </Button>
      <ResponsiveDialogClose asChild className='order-2 md:order-1'>
        <Button variant='outline' type='button'>
          Cancel
        </Button>
      </ResponsiveDialogClose>
    </ResponsiveDialogFooter>
  );
}

function LogOutThisDevice() {
  const {logOut, isPending} = useLogOut();
  return (
    <ConfirmFooter
      isPending={isPending}
      onConfirm={() => void logOut()}
      label='Log out'
      testId='log-out-button-session'
    />
  );
}

function useLogOutSession(session: Session, openRef: RefObject<boolean>) {
  const {revokeSession, isPending} = useRevokeSession();
  const [failed, setFailed] = useState(false);
  const logOut = async () => {
    setFailed(false);
    try {
      await revokeSession({id: session.id});
    } catch (error) {
      if (wasToasted(error)) return;
      if (openRef.current) setFailed(true);
      else toast.error(LOG_OUT_FAILED);
    }
  };
  return {logOut, isPending, failed};
}

/** Once logged out, the device leaves the list, and its confirmation closes with it. */
function LogOutSession({
  logOut,
  isPending,
  failed,
}: {
  logOut: () => Promise<void>;
  isPending: boolean;
  failed: boolean;
}) {
  return (
    <>
      {failed && (
        <ResponsiveDialogBody>
          <Alert variant='destructive' role='alert'>
            <CircleAlert aria-hidden='true' />
            <AlertDescription>{LOG_OUT_FAILED}</AlertDescription>
          </Alert>
        </ResponsiveDialogBody>
      )}
      <ConfirmFooter
        isPending={isPending}
        onConfirm={() => void logOut()}
        label='Log out'
        testId='revoke-session-button'
      />
    </>
  );
}
