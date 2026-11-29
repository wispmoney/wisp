import {CloudOff} from 'lucide-react';

import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {useGetSessions} from '../../api/use-get-sessions';
import {SettingsGroup, SettingsList} from '../settings-group';
import {SessionCard} from './session-card';
import {SessionRevokeAllDialog} from './session-revoke-all-dialog';

export function SessionList() {
  const {sessions, isError, isPending, refetch} = useGetSessions();

  // This device first, then the others, the most recently used first.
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
          ? 'Devices signed in to your account.'
          : `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'} signed in to your account.`
      }
    >
      {isError && sessions === undefined ? (
        <SessionsErrorBanner
          title='Sessions could not be loaded.'
          description='Check your connection and try again.'
          onRetry={() => void refetch()}
        />
      ) : (
        <div className='space-y-3'>
          {isError && sessions !== undefined && (
            <SessionsErrorBanner
              role='status'
              title='Sessions could not be refreshed.'
              description='Showing the last loaded list. Try again to refresh it.'
              onRetry={() => void refetch()}
            />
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

type SessionsErrorBannerProps = {
  title: string;
  description: string;
  role?: 'status';
  onRetry: () => void;
};

function SessionsErrorBanner({title, description, role, onRetry}: SessionsErrorBannerProps) {
  return (
    <Alert role={role} variant='destructive'>
      <CloudOff aria-hidden='true' />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
      <AlertAction>
        <Button variant='outline' size='sm' className='max-sm:h-11' onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
