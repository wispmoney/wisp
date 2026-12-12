import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {useKnownSize} from '@/hooks/use-known-size';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {ListBones, RowBone} from '../list-bones';
import {AccessTokenCard} from './access-token-card';
import {McpConnectionSettings} from './mcp-connection-settings';
import {useOpenCreateToken} from './use-open-create-token';

const NO_TOKENS = 'No access tokens yet.';

export function IntegrationsSettings() {
  const {data: tokens, isPending, isError, error, refetch} = usePersonalAccessTokens();
  const size = useKnownSize('access-tokens', tokens?.length);
  const openCreate = useOpenCreateToken();

  return (
    <>
      <PropertyGroup
        title='Access tokens'
        description="Connect an AI tool to ask about your spending. It can read everything Wisp knows about your money, but can't change anything."
        action={
          <TextAction
            className='-my-1 -mr-2 shrink-0 max-sm:-my-3 pointer-coarse:-my-3'
            onClick={(event) => openCreate(event)}
          >
            New token
          </TextAction>
        }
      >
        {isPending && (
          <ListBones
            label='Loading access tokens'
            size={size}
            empty={NO_TOKENS}
            row={<RowBone action='Revoke' />}
          />
        )}
        {isError && (
          <LoadErrorState
            size='section'
            title="Couldn't load access tokens"
            error={error}
            onRetry={refetch}
          />
        )}
        {tokens?.length === 0 && (
          <p className='py-3 text-body-small text-muted-foreground'>{NO_TOKENS}</p>
        )}
        {!!tokens?.length && (
          <ul>
            {tokens.map((token) => (
              <AccessTokenCard key={token.id} token={token} />
            ))}
          </ul>
        )}
      </PropertyGroup>
      {/* Under a list never loaded on this device, it waits for the tokens instead of being pushed down by them. */}
      {(size !== undefined || isError) && <McpConnectionSettings />}
    </>
  );
}
