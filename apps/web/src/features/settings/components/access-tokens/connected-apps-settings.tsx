import {FailedLoad} from '@/components/core/failed-load';
import {FoldBones} from '@/components/core/fold';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {ConnectAiTool} from './connect-ai-tool';
import {TokenList} from './token-list';

export function ConnectedAppsSettings() {
  const read = usePersonalAccessTokens();
  const failure = useHeldFailure(read, {countsFailedRefresh: true});
  const size = useKnownSize('access-tokens', read.data?.length);
  const isPlaceKnown = read.data !== undefined || failure !== undefined;
  return (
    <div className='flex flex-col gap-8'>
      <TokenList tokens={read.data} size={size ?? 0} failure={failure} />
      {isPlaceKnown ? <ConnectAiTool /> : size !== undefined && <FoldBones />}
      {read.data && failure && (
        <FailedLoad size='line' title="Couldn't refresh access tokens" failure={failure} />
      )}
    </div>
  );
}
