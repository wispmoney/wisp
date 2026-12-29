import type {TagWithCount} from '@wisp/contracts';
import {ChevronRight, Plus} from 'lucide-react';
import {useRef} from 'react';

import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad} from '@/components/core/failed-load';
import {Row} from '@/components/core/row';
import {type BoneRows, RowBones} from '@/components/core/row-bones';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {TagLabel} from '@/features/banking/components/tag-label';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {cn} from '@/utils/cn';

import {useOrganizeForm} from './organize-form';
import {useReturnToLink} from './use-return-to-link';

const PURPOSE = 'Group transactions that belong together, such as a trip or a renovation.';
const USUAL_TAGS = 4;
const BONES: BoneRows = [{title: 'Example trip', value: '12'}];

export function TagList() {
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  const size = useKnownSize('tags', tags?.length) ?? USUAL_TAGS;
  const {goTo, said} = useOrganizeForm();
  const list = useRef<HTMLDivElement>(null);
  useReturnToLink(list);

  const rows = () => {
    if (failure) return <FailedLoad title="Couldn't load your tags" failure={failure} />;
    if (!tags)
      return (
        <>
          <span role='status' className='sr-only'>
            Loading tags
          </span>
          <RowBones look='wrapped' leadsOn marked={false} count={Math.max(size, 1)} rows={BONES} />
        </>
      );
    if (tags.length === 0)
      return <EmptyText title='No tags yet' detail='Create one here or from a transaction.' />;
    return null;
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
            action
            leading={<Plus aria-hidden className='-ml-0.75 size-soft-glyph shrink-0 icon-stroke' />}
            title='New tag'
            onClick={({currentTarget}) => goTo({step: 'new-tag'}, currentTarget)}
          />
        </li>
        {!failure && tags?.map((tag) => <TagRow key={tag.id} tag={tag} />)}
      </ul>
      {rows()}
    </div>
  );
}

function TagRow({tag}: {tag: TagWithCount}) {
  const {goTo} = useOrganizeForm();
  const {transactionCount: count} = tag;
  return (
    <li>
      <Row
        look='wrapped'
        data-opens={tag.id}
        title={
          <>
            <span className='sr-only'>Edit </span>
            <TagLabel tag={tag} size='choice' />
          </>
        }
        value={
          <span className={cn(count === 0 && 'text-ink-quiet')}>
            <span className='sr-only'>with </span>
            {count.toLocaleString()}
            <span className='sr-only'> {count === 1 ? 'transaction' : 'transactions'}</span>
          </span>
        }
        icon={<ChevronRight />}
        onClick={({currentTarget}) => goTo({step: 'edit-tag', tag: tag.id}, currentTarget)}
      />
    </li>
  );
}
