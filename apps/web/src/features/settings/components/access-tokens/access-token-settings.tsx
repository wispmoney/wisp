import {KeyRound, Plus} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {SettingsGroup, SettingsList} from '../settings-group';
import {AccessTokenCard} from './access-token-card';

export function AccessTokenSettings({
  onCreate,
  headerCreateRef,
}: {
  onCreate: (event: React.MouseEvent<HTMLElement>) => void;
  /** The header's Create token, where focus lands after the first token replaces the empty state. */
  headerCreateRef: React.Ref<HTMLButtonElement>;
}) {
  const {data: tokens, isPending, isError, error, refetch} = usePersonalAccessTokens();
  const hasTokens = (tokens?.length ?? 0) > 0;

  return (
    <SettingsGroup
      id='access-tokens-heading'
      title='Access tokens'
      description='Access tokens let MCP clients, such as AI assistants, read your Wisp data.'
      action={
        hasTokens && (
          <Button ref={headerCreateRef} size='sm' onClick={onCreate} className='max-sm:h-11'>
            <Plus className='size-4' aria-hidden='true' />
            Create token
          </Button>
        )
      }
    >
      {isPending && <Skeleton className='h-24 w-full rounded-lg border bg-card' />}
      {isError && (
        <LoadErrorState title="Couldn't load access tokens" error={error} onRetry={refetch} />
      )}
      {tokens?.length === 0 && (
        <StateMessage
          icon={KeyRound}
          title='No access tokens yet'
          description='Create a token to connect an MCP client.'
        >
          <Button onClick={onCreate} className='max-sm:h-11'>
            Create token
          </Button>
        </StateMessage>
      )}
      {hasTokens && (
        <SettingsList>
          {tokens?.map((token) => (
            <AccessTokenCard key={token.id} token={token} />
          ))}
        </SettingsList>
      )}
    </SettingsGroup>
  );
}
