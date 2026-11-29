import {KeyRound, Plus} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {useIsMobile} from '@/hooks/use-is-mobile';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {SettingsGroup, SettingsList, SettingsRowButton} from '../settings-group';
import {AccessTokenCard} from './access-token-card';

export function AccessTokenSettings({
  onCreate,
  listedCreateRef,
}: {
  onCreate: (event: React.MouseEvent<HTMLElement>) => void;
  /**
   * The listed tokens' Create token, beside the heading from md and closing the list on phones, where focus lands after
   * the first token replaces the empty state.
   */
  listedCreateRef: React.Ref<HTMLButtonElement>;
}) {
  const {data: tokens, isPending, isError, error, refetch} = usePersonalAccessTokens();
  const hasTokens = (tokens?.length ?? 0) > 0;
  // One of the two exists at a time: a hidden row would still count as the list's last and draw a border.
  const isMobile = useIsMobile();

  return (
    <SettingsGroup
      id='access-tokens-heading'
      title='Access tokens'
      description="Access tokens let AI tools, such as Claude Code, read your accounts and transactions. They can't change anything."
      action={
        hasTokens &&
        !isMobile && (
          <Button ref={listedCreateRef} size='sm' onClick={onCreate}>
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
          {isMobile && (
            <SettingsRowButton
              ref={listedCreateRef}
              tone='create'
              onClick={onCreate}
              label={
                // The plus in the rows' icon column, so the label lines up with the token names.
                <span className='flex items-center gap-3'>
                  <Plus className='size-5' aria-hidden='true' />
                  Create token
                </span>
              }
            />
          )}
        </SettingsList>
      )}
    </SettingsGroup>
  );
}
