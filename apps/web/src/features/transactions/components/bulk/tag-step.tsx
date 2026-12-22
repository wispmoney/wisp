import type {Tag} from '@wisp/contracts';

import {useNotice} from '@/components/core/use-notice';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useTaggedCount} from '@/features/banking/api/use-tagged-count';

import {FindOrAddTag} from '../find-or-add-tag';
import {type BulkDraft, knowsEveryRow, taggedRows} from './bulk-draft';
import {Scope} from './scope';

function taggedNote(count: number | undefined) {
  if (count === undefined) return 'Some may already have this tag';
  if (count === 0) return null;
  return `${count.toLocaleString()} already ${count === 1 ? 'has' : 'have'} this tag`;
}

export function BulkTagStep({
  draft,
  latest,
  onChoose,
}: {
  draft: BulkDraft;
  latest: () => {isShown: boolean; draft: BulkDraft};
  onChoose: (tag: Tag) => void;
}) {
  const {tags} = useGetTags();
  const notice = useNotice();
  const {tag, filters, matching, saves} = draft;
  const isKnown = knowsEveryRow(draft);
  const counted = useTaggedCount(isKnown ? null : filters, matching, tag?.id);
  return (
    <div className='flex flex-col pt-1.25 wide:pt-2.5'>
      <p className='text-selection text-ink-quiet'>
        <Scope draft={draft} />
      </p>
      <p className='mb-1 min-h-lh text-detail text-ink-quiet'>
        {tag && taggedNote(isKnown ? taggedRows(draft, tag) : counted)}
      </p>
      <FindOrAddTag
        value={tag?.id ?? null}
        onValueChange={(id) => onChoose(tags!.find((known) => known.id === id)!)}
        onCreated={(created) => {
          const now = latest().draft;
          if (now.tag === tag && now.saves === saves) onChoose(created);
        }}
        isShown={() => latest().isShown}
        onUnseenFailure={(_name, text) => notice(text)}
      />
    </div>
  );
}
