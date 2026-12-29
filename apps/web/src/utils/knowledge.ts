import type {FetchStatus} from '@tanstack/react-query';

export type Knowledge = 'known' | 'awaited' | 'unknown';

export function knowledgeOf(
  {
    data,
    isPlaceholderData,
    fetchStatus,
  }: {data: unknown; isPlaceholderData: boolean; fetchStatus: FetchStatus},
  {isOlder = false} = {},
): Knowledge {
  if (data !== undefined && !isPlaceholderData && !isOlder) return 'known';
  return fetchStatus === 'fetching' ? 'awaited' : 'unknown';
}
