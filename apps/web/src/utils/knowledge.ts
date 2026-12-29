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

type Listed = {ids: readonly string[]; expected?: readonly string[]};

const lacksAny = (ids: readonly string[], expected: readonly string[]) =>
  expected.some((id) => !ids.includes(id));

export function compareLists(one: Listed, other: Listed) {
  const isFirstOlder = lacksAny(one.ids, other.expected ?? other.ids);
  const isSecondOlder = lacksAny(other.ids, one.expected ?? one.ids);
  return {isFirstOlder, isSecondOlder, differ: isFirstOlder || isSecondOlder};
}
