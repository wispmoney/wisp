import {CloudOff} from 'lucide-react';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {LoadErrorState} from '@/components/shared/state-message';
import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {useGetSessions} from '../../api/use-get-sessions';
import {SessionCard} from './session-card';
import {SessionRevokeAllDialog} from './session-revoke-all-dialog';

export function SessionList() {
  const {sessions, isError, error, isPending, refetch} = useGetSessions();
  const rateLimit = rateLimitDescription(error);

  const ordered = [...(sessions ?? [])].sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );
  const hasOthers = ordered.some((session) => !session.isCurrent);

  return (
    <section id='setting-devices' aria-labelledby='devices-heading' className='mt-8'>
      <div className='flex min-h-9 flex-wrap items-end gap-x-2 border-b border-border/60 pb-1.5'>
        <h3
          id='devices-heading'
          className='flex-1 text-body-small font-medium whitespace-nowrap text-muted-foreground'
        >
          Logged-in devices
        </h3>
        {hasOthers && <SessionRevokeAllDialog />}
      </div>
      {isError && sessions === undefined ? (
        <LoadErrorState
          size='section'
          title="Couldn't load devices"
          error={error}
          onRetry={refetch}
        />
      ) : (
        <>
          {isError && sessions !== undefined && (
            <Alert role='status' variant='destructive' className='mt-3'>
              <CloudOff aria-hidden='true' />
              <AlertTitle>{"Couldn't refresh devices"}</AlertTitle>
              <AlertDescription>
                Showing the last loaded list. {rateLimit ?? 'Try again to refresh it.'}
              </AlertDescription>
              <AlertAction>
                <Button variant='outline' size='sm' onClick={() => void refetch()}>
                  Try again
                </Button>
              </AlertAction>
            </Alert>
          )}
          {isPending && <Skeleton className='mt-2 h-14 w-full rounded-lg' />}
          {ordered.length > 0 && (
            <ul>
              {ordered.map((session) => (
                <SessionCard key={session.id} session={session} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
