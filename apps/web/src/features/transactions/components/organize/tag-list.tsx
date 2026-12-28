import type {TagWithCount} from '@wisp/contracts';
import {Ellipsis, Plus} from 'lucide-react';
import {type ReactNode, useRef} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {IconButton} from '@/components/core/icon-button';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {RowShape} from '@/components/core/row';
import {BoneGrid} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagMark} from '@/features/banking/components/tag-mark';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {cn} from '@/utils/cn';

import {CountRow} from './count-row';
import {ListHead} from './list-head';
import {useOrganizeForm} from './organize-form';
import {SCOPE} from './scope';
import {useReturnToRow} from './use-return-to-row';

const PURPOSE = 'Group transactions that belong together, such as a trip or a renovation.';
const USUAL_TAGS = 4;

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
          <BoneGrid count={Math.max(size, 1)}>
            {() => (
              <TagRowLook
                row={
                  <RowShape
                    look='wrapped'
                    leading={<LineBone className='size-mark' />}
                    title={<WordBone words='Example trip' />}
                    value={<WordBone className='w-8' />}
                  />
                }
                action={
                  <span className='grid size-control place-items-center'>
                    <LineBone className='size-glyph' />
                  </span>
                }
              />
            )}
          </BoneGrid>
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
        className={cn(
          'pt-1 font-text text-copy text-balance wrap-anywhere text-ink-soft',
          said !== null && 'pinned-paper -top-(--under-lid) z-20 pb-1 short:top-auto',
        )}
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

const TagRowLook = ({row, action}: {row: ReactNode; action: ReactNode}) => (
  <div className='flex items-center gap-2'>
    <span className='min-w-0 flex-1'>{row}</span>
    {action}
  </div>
);

function TagRow({tag}: {tag: TagWithCount}) {
  const {goTo} = useOrganizeForm();
  return (
    <li>
      <TagRowLook
        row={
          <CountRow
            mark={<TagMark tag={tag} />}
            name={tag.name}
            count={tag.transactionCount}
            opens={tag.id}
            filter={{tagIds: [tag.id]}}
          />
        }
        action={
          <IconButton
            label={`Edit ${tag.name}`}
            icon={<Ellipsis />}
            data-opens={`edit ${tag.id}`}
            onClick={() => goTo({step: 'edit-tag', tag: tag.id})}
          />
        }
      />
    </li>
  );
}
