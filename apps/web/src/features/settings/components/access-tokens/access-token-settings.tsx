import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Skeleton} from '@/components/ui/skeleton';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {AccessTokenCard} from './access-token-card';
import {useOpenCreateToken} from './use-open-create-token';

export function AccessTokenSettings() {
  const {data: tokens, isPending, isError, error, refetch} = usePersonalAccessTokens();
  const openCreate = useOpenCreateToken();

  return (
    <PropertyGroup
      id='setting-access-tokens'
      title='Access tokens'
      description="Connect an AI tool to Wisp to ask about your spending. It can read everything Wisp knows about your money, but can't change anything."
      action={
        <TextAction
          className='-my-1 -mr-2 shrink-0 max-sm:-my-3 pointer-coarse:-my-3'
          onClick={(event) => openCreate(event)}
        >
          New token
        </TextAction>
      }
    >
      {isPending && <Skeleton className='mt-2 h-14 w-full rounded-lg' />}
      {isError && (
        <LoadErrorState
          size='section'
          title="Couldn't load access tokens"
          error={error}
          onRetry={refetch}
        />
      )}
      {tokens?.length === 0 && (
        <p className='py-3 text-body-small text-muted-foreground'>No access tokens yet.</p>
      )}
      {!!tokens?.length && (
        <ul>
          {tokens.map((token) => (
            <AccessTokenCard key={token.id} token={token} />
          ))}
        </ul>
      )}
    </PropertyGroup>
  );
}
