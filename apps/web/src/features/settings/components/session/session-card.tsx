import type {Session} from '@wisp/contracts';
import {differenceInMinutes, formatDistanceToNowStrict} from 'date-fns';
import {ChevronRight, CircleAlert} from 'lucide-react';
import {type RefObject, createElement, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {Alert, AlertDescription} from '@/components/ui/alert';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {useLogOut} from '@/hooks/use-logout';
import {wasToasted} from '@/utils/api';

import {useRevokeSession} from '../../api/use-revoke-session';
import {formatMoment} from '../../utils/format-settings-date';
import {getSessionIcon} from '../../utils/get-session-icon';
import {DetailAction, DetailHeader, DetailRow, DetailRows} from '../detail-sheet';

/** When a session was last used, rounded: under five minutes is now. */
const lastActive = (lastSeenAt: string) =>
  differenceInMinutes(new Date(), new Date(lastSeenAt)) < 5
    ? 'Active now'
    : `Active ${formatDistanceToNowStrict(new Date(lastSeenAt), {addSuffix: true})}`;

function SessionStatus({session}: {session: Session}) {
  return session.isCurrent ? (
    <span className='inline-flex items-center gap-1.5 font-medium text-success'>
      <span aria-hidden='true' className='block size-1.5 rounded-full bg-success' />
      This device
    </span>
  ) : (
    <span title={formatMoment(session.lastSeenAt)}>{lastActive(session.lastSeenAt)}</span>
  );
}

/** One row of the sessions list: it opens the session's details, where it can be logged out. */
export function SessionCard({session}: {session: Session}) {
  const icon = () =>
    createElement(getSessionIcon(session), {className: 'size-5 shrink-0', 'aria-hidden': true});
  // Read when a logout fails: the details may have started closing, and still be animating out, by then.
  const openRef = useRef(false);
  // Leaving the page takes the details with it without closing them.
  useEffect(
    () => () => {
      openRef.current = false;
    },
    [],
  );
  // Kept here, above the details, so details reopened while a logout runs show it running and how it ended.
  const logOut = useLogOutSession(session, openRef);

  return (
    <ResponsiveDialog onOpenChange={(open) => (openRef.current = open)}>
      <ResponsiveDialogTrigger asChild>
        <button
          type='button'
          className='flex min-h-16 w-full touch-manipulation items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
          data-testid='session-card'
          data-current-session={session.isCurrent}
        >
          <span className='text-muted-foreground'>{icon()}</span>
          <span className='min-w-0 flex-1'>
            <span className='block truncate text-body font-medium'>{session.name}</span>
            <span className='mt-0.5 flex min-w-0 items-center gap-1.5 text-body-small text-muted-foreground'>
              <span className='shrink-0'>
                <SessionStatus session={session} />
              </span>
              {session.location && (
                <>
                  <span aria-hidden='true'>·</span>
                  <span className='min-w-0 truncate'>{session.location}</span>
                </>
              )}
            </span>
          </span>
          <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
        </button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='close' className='md:max-w-md'>
        <DetailHeader
          icon={icon()}
          title={session.name}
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
        <ResponsiveDialogFooter>
          {session.isCurrent ? <LogOutThisDevice /> : <LogOutSession {...logOut} />}
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function LogOutThisDevice() {
  const {logOut, isPending} = useLogOut();
  return (
    <DetailAction
      onClick={() => void logOut()}
      disabled={isPending}
      data-testid='log-out-button-session'
    >
      {isPending ? 'Logging out…' : 'Log out this device'}
    </DetailAction>
  );
}

/** Logs another session out: a failure shows in its details while they are open, or as a toast once they close. */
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
      else toast.error('The session could not be logged out. Try again.');
    }
  };
  return {logOut, isPending, failed};
}

/**
 * Another device signs in again to undo this, so it acts at once, without a confirmation. Once logged out, the session
 * leaves the list, and its details close with it.
 */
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
    <div className='grid gap-2'>
      {failed && (
        <Alert variant='destructive' role='alert'>
          <CircleAlert aria-hidden='true' />
          <AlertDescription>The session could not be logged out. Try again.</AlertDescription>
        </Alert>
      )}
      <DetailAction
        onClick={() => void logOut()}
        disabled={isPending}
        data-testid='revoke-session-button'
      >
        {isPending ? 'Logging out…' : 'Log out'}
      </DetailAction>
    </div>
  );
}
