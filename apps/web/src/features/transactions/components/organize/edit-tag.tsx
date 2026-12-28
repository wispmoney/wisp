import type {TagWithCount} from '@wisp/contracts';
import {Merge, Trash2} from 'lucide-react';
import {useEffect, useEffectEvent, useState} from 'react';

import {Button} from '@/components/core/button';
import {useWide} from '@/components/core/use-wide';
import {useGetTags, useTagChanging, useUpdateTag} from '@/features/banking/api/use-notes-and-tags';

import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {type TagDraft, TagFields} from './tag-fields';
import {useTagFailure} from './use-tag-failure';

const SAVE_FAILED = "Couldn't save the tag. Try again.";

const draftOf = ({name, color}: TagWithCount): TagDraft => ({name, color});

export function EditTag({tag, hasOthers}: {tag: TagWithCount; hasOthers: boolean}) {
  const {goTo, isLive, toTags} = useOrganizeForm();
  const wide = useWide();
  const [draft, setDraft] = useState(() => draftOf(tag));
  const [base, setBase] = useState(draft);
  const failure = useTagFailure(SAVE_FAILED, draft);
  const {updateTag} = useUpdateTag();
  const isSaving = useTagChanging(tag.id, 'update');
  const busy = useTagChanging(tag.id);
  const {tags} = useGetTags();
  const saved = tags?.find(({id}) => id === tag.id);
  const [waiting, setWaiting] = useState(busy);
  if (waiting && !busy) {
    setWaiting(false);
    if (saved) {
      setDraft(draftOf(saved));
      setBase(draftOf(saved));
    }
  }
  const isGone = tags !== undefined && !saved;
  const leave = useEffectEvent(() => toTags());
  useEffect(() => {
    if (isGone) leave();
  }, [isGone]);

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return failure.refuseEmpty();
    const renamed = failure.mayHaveSaved() || name !== base.name;
    const recoloured = failure.mayHaveSaved() || draft.color !== base.color;
    if (!renamed && !recoloured) return toTags();
    const reportFailure = failure.attempt();
    try {
      await updateTag({
        id: tag.id,
        ...(renamed && {name}),
        ...(recoloured && {color: draft.color}),
      });
      if (isLive()) toTags();
    } catch (error) {
      reportFailure(error);
    }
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
      <div className='mt-4 flex flex-col items-start border-t border-rule pt-1'>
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
        busy={isSaving}
        disabled={busy}
        onCommit={() => void save()}
      >
        Save tag
      </StepFoot>
    </>
  );
}
