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
  isShown,
  onChange,
}: {
  draft: BulkDraft;
  isShown: () => boolean;
  onChange: (change: (now: BulkDraft) => Partial<BulkDraft>) => void;
}) {
  const {tags} = useGetTags();
  const notice = useNotice();
  const {tag, filters, matching} = draft;
  const isKnown = knowsEveryRow(draft);
  const counted = useTaggedCount(isKnown ? null : filters, matching, tag?.id);
  const choose = (next: Tag) => onChange(() => ({tag: next}));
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
        onValueChange={(id) => choose(tags!.find((known) => known.id === id)!)}
        onCreated={(created) => onChange((now) => (now.tag === tag ? {tag: created} : {}))}
        isShown={isShown}
        onUnseenFailure={(_name, text) => notice(text)}
      />
    </div>
  );
}
