import type {TagWithCount} from '@wisp/contracts';
import {type ReactNode, useEffect, useEffectEvent, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {useOrganizeForm} from './organize-form';
import {NOT_FOUND} from './use-tag-write';

function useLastSeen(id: string | undefined, tags: TagWithCount[] | undefined) {
  const tag = tags?.find((tag) => tag.id === id);
  const [seen, setSeen] = useState(tag);
  if (tag && tag !== seen) setSeen(tag);
  return tag ?? seen;
}

export function TagOf({
  id,
  other,
  children,
}: {
  id: string | undefined;
  other?: string;
  children: (tag: TagWithCount, found: {hasOthers: boolean; other?: TagWithCount}) => ReactNode;
}) {
  const {backToTargets, toTags} = useOrganizeForm();
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  const tag = useLastSeen(id, tags);
  const target = useLastSeen(other, tags);
  const isFound = tag !== undefined && (other === undefined || target !== undefined);
  const isUnknown = tags !== undefined && !isFound;
  const leave = useEffectEvent(() => (tag ? backToTargets : toTags)(NOT_FOUND));
  useEffect(() => {
    if (isUnknown) leave();
  }, [isUnknown]);
  if (isFound)
    return children(tag, {
      hasOthers: tags?.some((tag) => tag.id !== id) ?? false,
      other: target,
    });
  if (failure) return <FailedLoad title="Couldn't load the tag" titleAs='h3' failure={failure} />;
  return (
    <>
      <span role='status' className='sr-only'>
        Loading the tag
      </span>
      <RowBones look='wrapped' count={2} />
    </>
  );
}
