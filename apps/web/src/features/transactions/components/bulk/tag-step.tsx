import type {Tag} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {WidestLabel} from '@/components/core/widest-label';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useTaggedCount} from '@/features/banking/api/use-tagged-count';
import {FindOrAddTag} from '@/features/banking/components/find-or-add-tag';
import {countText} from '@/utils/count-label';

import {type BulkDraft, knowsEveryRow, taggedRows} from './bulk-draft';

const UNCOUNTED = 'Some may already have this tag';

const tagged = (count: number) =>
  `${countText(count)} already ${count === 1 ? 'has' : 'have'} this tag`;

export function TaggedNote({draft}: {draft: BulkDraft}) {
  const {tag, filters, matching, selected} = draft;
  const isKnown = knowsEveryRow(draft);
  const counted = useTaggedCount(isKnown ? null : filters, matching, tag?.id);
  const note = () => {
    if (!tag) return null;
    const count = isKnown ? taggedRows(draft, tag) : counted;
    if (count === undefined) return UNCOUNTED;
    return count > 0 ? tagged(count) : null;
  };
  return (
    <p role='status' className='w-full text-detail text-ink-quiet tabular-nums'>
      <WidestLabel
        holdsHeight
        labels={isKnown ? [tagged(selected)] : [UNCOUNTED, tagged(selected)]}
      >
        {note()}
      </WidestLabel>
    </p>
  );
}

export function BulkTagStep({
  draft: {tag, saves},
  latest,
  onChoose,
}: {
  draft: BulkDraft;
  latest: () => {isShown: boolean; draft: BulkDraft};
  onChoose: (tag: Tag) => void;
}) {
  const {tags} = useGetTags();
  return (
    <FindOrAddTag
      value={tag?.id ?? null}
      onValueChange={(id) => onChoose(tags!.find((known) => known.id === id)!)}
      onCreated={(created) => {
        const now = latest().draft;
        if (now.tag === tag && now.saves === saves) onChoose(created);
      }}
      isShown={() => latest().isShown}
      onUnseenFailure={(_name, text) => notice.failure(text)}
    />
  );
}
