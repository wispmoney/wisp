import {KeyRound, Plus} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {SettingsGroup, SettingsList, SettingsRowButton} from '../settings-group';
import {AccessTokenCard} from './access-token-card';

export function AccessTokenSettings({
  onCreate,
  headerCreateRef,
  rowCreateRef,
}: {
  onCreate: (event: React.MouseEvent<HTMLElement>) => void;
  /**
   * The listed tokens' Create token, beside the heading from md and closing the list on phones, where focus lands after
   * the first token replaces the empty state.
   */
  headerCreateRef: React.Ref<HTMLButtonElement>;
  rowCreateRef: React.Ref<HTMLButtonElement>;
}) {
  const {data: tokens, isPending, isError, error, refetch} = usePersonalAccessTokens();
  const hasTokens = (tokens?.length ?? 0) > 0;

  return (
    <SettingsGroup
      id='access-tokens-heading'
      title='Access tokens'
      description='Access tokens let AI tools, such as Claude Code, read your Wisp data.'
      action={
        hasTokens && (
          <Button ref={headerCreateRef} size='sm' onClick={onCreate} className='max-md:hidden'>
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
          description='Create a token to connect an AI tool.'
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
          {/* On phones the heading keeps the full width, and adding closes the list as a row of its own. */}
          <SettingsRowButton
            ref={rowCreateRef}
            tone='create'
            onClick={onCreate}
            className='md:hidden'
            label={
              // The plus in the rows' icon column, so the label lines up with the token names.
              <span className='flex items-center gap-3'>
                <Plus className='size-5' aria-hidden='true' />
                Create token
              </span>
            }
          />
        </SettingsList>
      )}
    </SettingsGroup>
  );
}
