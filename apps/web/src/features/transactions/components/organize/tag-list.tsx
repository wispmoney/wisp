import type {TagWithCount} from '@wisp/contracts';
import {Ellipsis, Plus} from 'lucide-react';
import {useRef} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {JoinedRow, RowAction} from '@/components/core/joined-row';
import {LineBone} from '@/components/core/line-bone';
import {Row, RowLink} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagLabel} from '@/features/banking/components/tag-label';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {cn} from '@/utils/cn';

import {useOrganizeForm} from './organize-form';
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
          {Array.from({length: Math.max(size, 1)}, (_, index) => (
            <JoinedRow
              key={index}
              row={<RowBones look='wrapped' marked={false} count={1} rows={BONES} />}
              action={
                <span aria-hidden className='grid place-items-center'>
                  <LineBone className='size-glyph' />
                </span>
              }
            />
          ))}
        </>
      );
    return (
      tags.length === 0 && (
        <p className='pt-1 font-text text-copy text-balance text-ink-quiet'>
          No tags yet. Create one here or from a transaction.
        </p>
      )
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
      <ul className='pt-1'>
        <li>
          <Row
            data-opens='new-tag'
            className='text-action'
            leading={<Plus aria-hidden className='-ml-0.75 size-soft-glyph shrink-0 icon-stroke' />}
            title='New tag'
            onClick={() => goTo({step: 'new-tag'})}
          />
        </li>
        {!failure && tags?.map((tag) => <TagRow key={tag.id} tag={tag} />)}
      </ul>
      {rows()}
    </div>
  );
}

function TagRow({tag}: {tag: TagWithCount}) {
  const {goTo, leaveBy} = useOrganizeForm();
  const {transactionCount: count} = tag;
  return (
    <li>
      <JoinedRow
        row={
          <RowLink
            to='/transactions'
            search={{tagIds: [tag.id]}}
            data-opens={tag.id}
            onClick={({currentTarget}) => leaveBy(currentTarget)}
            title={<TagLabel tag={tag} size='choice' />}
            value={
              <span className={cn(count === 0 && 'text-ink-quiet')}>
                {count.toLocaleString()}
                <span className='sr-only'> {count === 1 ? 'transaction' : 'transactions'}</span>
              </span>
            }
          />
        }
        action={
          <RowAction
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
