import type {Tag} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {useTaggedCount} from '@/features/banking/api/use-tagged-count';
import {FindOrAddTag} from '@/features/banking/components/find-or-add-tag';

import {type BulkDraft, knowsEveryRow, taggedRows} from './bulk-draft';

const UNCOUNTED = 'Some may already have this tag';

const tagged = (count: number) =>
  `${count.toLocaleString()} already ${count === 1 ? 'has' : 'have'} this tag`;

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
  const {tag, filters, matching, saves, selected} = draft;
  const isKnown = knowsEveryRow(draft);
  const counted = useTaggedCount(isKnown ? null : filters, matching, tag?.id);
  const note = () => {
    if (!tag) return undefined;
    const count = isKnown ? taggedRows(draft, tag) : counted;
    if (count === undefined) return UNCOUNTED;
    return count > 0 ? tagged(count) : undefined;
  };
  return (
    <FindOrAddTag
      value={tag?.id ?? null}
      noteOnChosen={{
        text: note(),
        room: isKnown ? [tagged(selected)] : [UNCOUNTED, tagged(selected)],
      }}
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
