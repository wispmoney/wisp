import type {TagWithCount} from '@wisp/contracts';
import {Merge, ReceiptText, Trash2} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {useWide} from '@/components/core/use-wide';
import {useTagChanging, useUpdateTag} from '@/features/banking/api/use-notes-and-tags';

import {transactionCount} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {type TagDraft, TagFields} from './tag-fields';
import {useReturnToLink} from './use-return-to-link';
import {useTagFailure} from './use-tag-failure';
import {useTagWrite} from './use-tag-write';

const SAVE_FAILED = "Couldn't save the tag. Try again.";

const draftOf = ({name, color}: TagWithCount): TagDraft => ({name, color});

function useDraft(tag: TagWithCount, busy: boolean) {
  const [saved, setSaved] = useState(() => draftOf(tag));
  const [draft, setDraft] = useState(saved);
  if (!busy && (tag.name !== saved.name || tag.color !== saved.color)) {
    setSaved(draftOf(tag));
    setDraft({
      name: draft.name === saved.name ? tag.name : draft.name,
      color: draft.color === saved.color ? tag.color : draft.color,
    });
  }
  return {saved, draft, setDraft};
}

export function EditTag({tag, hasOthers}: {tag: TagWithCount; hasOthers: boolean}) {
  const {goTo, toTags, leaveBy} = useOrganizeForm();
  const ways = useRef<HTMLDivElement>(null);
  useReturnToLink(ways);
  const wide = useWide();
  const {saved, draft, setDraft} = useDraft(tag, useTagChanging(tag.id));
  const failure = useTagFailure(SAVE_FAILED, draft);
  const {updateTag} = useUpdateTag();
  const {send, isWriting, busy} = useTagWrite({id: tag.id, action: 'update', failure});

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return failure.refuseEmpty();
    const renamed = failure.mayHaveSaved() || name !== saved.name;
    const recoloured = failure.mayHaveSaved() || draft.color !== saved.color;
    if (!renamed && !recoloured) return toTags();
    await send(() =>
      updateTag({id: tag.id, ...(renamed && {name}), ...(recoloured && {color: draft.color})}),
    );
  };

  return (
    <>
      <TagFields
        autoFocus={wide}
        draft={draft}
        busy={busy}
        problem={failure.nameProblem}
        onName={(name) => {
          setDraft({...draft, name});
          failure.clearName();
        }}
        onColor={(color) => setDraft({...draft, color})}
        onSubmit={() => void save()}
      />
      <div ref={ways} className='mt-4 flex flex-col items-start border-t border-rule pt-1'>
        {tag.transactionCount > 0 && (
          <TextLink
            to='/transactions'
            search={{tagIds: [tag.id]}}
            icon={<ReceiptText aria-hidden />}
            data-opens='transactions'
            onClick={({currentTarget}) => leaveBy(currentTarget)}
          >
            {`See ${transactionCount(tag.transactionCount)}`}
          </TextLink>
        )}
        {hasOthers && (
          <Button
            variant='text'
            icon={<Merge />}
            locked={busy}
            data-opens='merge'
            onClick={() => goTo({step: 'merge-tag', tag: tag.id})}
          >
            Merge into another tag
          </Button>
        )}
        <Button
          variant='text'
          tone='negative'
          icon={<Trash2 />}
          locked={busy}
          data-opens='delete'
          onClick={() => goTo({step: 'delete-tag', tag: tag.id})}
        >
          Delete tag
        </Button>
      </div>
      <StepFoot
        failure={failure.inPlace}
        busy={isWriting}
        disabled={busy}
        onCommit={() => void save()}
      >
        Save tag
      </StepFoot>
    </>
  );
}
