import {CloudOff} from 'lucide-react';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {LoadErrorState} from '@/components/shared/state-message';
import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {SentenceBone} from '@/features/dashboard/components/loading';
import {useKnownSize} from '@/hooks/use-known-size';

import {useGetSessions} from '../../api/use-get-sessions';
import {ListBones, RowBone} from '../list-bones';
import {ScrollingGroup} from '../pinned-settings';
import {SessionCard} from './session-card';
import {SessionRevokeAllDialog} from './session-revoke-all-dialog';

export function SessionList() {
  const {sessions, isError, error, isPending, refetch} = useGetSessions();
  const size = useKnownSize('devices', sessions?.length);
  const rateLimit = rateLimitDescription(error);

  const ordered = [...(sessions ?? [])].sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );
  const hasOthers = ordered.some((session) => !session.isCurrent);

  return (
    <ScrollingGroup
      title='Logged-in devices'
      action={
        hasOthers ? (
          <SessionRevokeAllDialog />
        ) : (
          isPending &&
          (size ?? 1) > 1 && (
            <span className='flex h-7 items-center px-2 text-body-small max-sm:h-11 pointer-coarse:h-11'>
              <SentenceBone>Log out other devices</SentenceBone>
            </span>
          )
        )
      }
    >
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
          {isPending && (
            <ListBones
              label='Loading devices'
              // This device is always one of them.
              size={size ?? 1}
              empty=''
              row={<RowBone action='Log out' />}
            />
          )}
          {ordered.length > 0 && (
            <ul>
              {ordered.map((session) => (
                <SessionCard key={session.id} session={session} />
              ))}
            </ul>
          )}
        </>
      )}
    </ScrollingGroup>
  );
}
