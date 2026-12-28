import type {TagWithCount} from '@wisp/contracts';
import {type ReactNode, useEffect, useEffectEvent, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {useOrganizeForm} from './organize-form';

type Found = {tag: TagWithCount; other: TagWithCount | undefined};

export function TagOf({
  id,
  other,
  children,
}: {
  id: string | undefined;
  other?: string;
  children: (tag: TagWithCount, found: {hasOthers: boolean; other?: TagWithCount}) => ReactNode;
}) {
  const {toTags} = useOrganizeForm();
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  const [opened, setOpened] = useState<Found>();
  const tag = tags?.find((tag) => tag.id === id);
  const target = tags?.find((tag) => tag.id === other);
  if (tag && (other === undefined || target) && !opened) setOpened({tag, other: target});
  const isUnknown = tags !== undefined && !opened;
  const leave = useEffectEvent(() => toTags());
  useEffect(() => {
    if (isUnknown) leave();
  }, [isUnknown]);
  if (opened)
    return children(opened.tag, {
      hasOthers: tags?.some((tag) => tag.id !== id) ?? false,
      other: opened.other,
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
