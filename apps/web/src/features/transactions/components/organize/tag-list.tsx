import type {TagWithCount} from '@wisp/contracts';
import {Ellipsis, Plus} from 'lucide-react';
import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {IconButton} from '@/components/core/icon-button';
import {RowBones} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagMark} from '@/features/banking/components/tag-mark';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';

import {CountRow} from './count-row';
import {ListHead} from './list-head';
import {useOrganizeForm} from './organize-form';
import {SCOPE} from './scope';
import {useReturnToRow} from './use-return-to-row';

const PURPOSE = 'Group transactions that belong together, such as a trip or a renovation.';
const USUAL_TAGS = 4;
const BONES = [{title: 'Example trip', value: '12'}];

export function TagList() {
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  const size = useKnownSize('tags', tags?.length) ?? USUAL_TAGS;
  const {goTo, said} = useOrganizeForm();
  const list = useRef<HTMLDivElement>(null);
  useReturnToRow(list, tags !== undefined);

  const rows = () => {
    if (failure) return <FailedLoad title="Couldn't load your tags" failure={failure} />;
    if (!tags)
      return (
        <>
          <span role='status' className='sr-only'>
            Loading tags
          </span>
          <RowBones look='wrapped' count={Math.max(size, 1)} rows={BONES} />
        </>
      );
    if (tags.length === 0)
      return (
        <p className='font-text text-copy text-balance text-ink-quiet'>
          No tags yet. Create one here or from a transaction.
        </p>
      );
    return (
      <ul>
        {tags.map((tag) => (
          <TagRow key={tag.id} tag={tag} />
        ))}
      </ul>
    );
  };

  return (
    <div ref={list}>
      <p
        role='status'
        className='pt-1 font-text text-copy text-balance wrap-anywhere text-ink-soft'
      >
        {said ?? PURPOSE}
      </p>
      <ListHead
        action={
          <Button
            variant='text'
            icon={<Plus />}
            data-opens='new-tag'
            onClick={() => goTo({step: 'new-tag'})}
          >
            New tag
          </Button>
        }
      >
        {SCOPE}
      </ListHead>
      {rows()}
    </div>
  );
}

function TagRow({tag}: {tag: TagWithCount}) {
  const {goTo} = useOrganizeForm();
  return (
    <li className='flex items-center gap-2'>
      <span className='min-w-0 flex-1'>
        <CountRow
          mark={<TagMark tag={tag} />}
          name={tag.name}
          count={tag.transactionCount}
          opens={tag.id}
          filter={{tagIds: [tag.id]}}
        />
      </span>
      <IconButton
        label={`Edit ${tag.name}`}
        icon={<Ellipsis />}
        data-opens={`edit ${tag.id}`}
        onClick={() => goTo({step: 'edit-tag', tag: tag.id})}
      />
    </li>
  );
}
