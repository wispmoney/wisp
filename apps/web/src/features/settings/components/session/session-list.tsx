import {CloudOff} from 'lucide-react';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {LoadErrorState} from '@/components/shared/state-message';
import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {useGetSessions} from '../../api/use-get-sessions';
import {SettingsGroup, SettingsList} from '../settings-group';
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
    <SettingsGroup
      id='active-sessions-heading'
      title='Active sessions'
      description={
        sessions === undefined
          ? 'Devices logged in to your account.'
          : `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'} logged in to your account.`
      }
    >
      {isError && sessions === undefined ? (
        <LoadErrorState
          size='section'
          title="Couldn't load sessions"
          error={error}
          onRetry={refetch}
        />
      ) : (
        <div className='space-y-3'>
          {isError && sessions !== undefined && (
            <Alert role='status' variant='destructive'>
              <CloudOff aria-hidden='true' />
              <AlertTitle>{"Couldn't refresh sessions"}</AlertTitle>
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
          {isPending && <Skeleton className='h-16 w-full rounded-lg border bg-card' />}
          {ordered.length > 0 && (
            <SettingsList>
              {ordered.map((session) => (
                <SessionCard key={session.id} session={session} />
              ))}
              {hasOthers && <SessionRevokeAllDialog />}
            </SettingsList>
          )}
        </div>
      )}
    </SettingsGroup>
  );
}
