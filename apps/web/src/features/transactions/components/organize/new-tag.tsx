import {type TagColor, nextTagColor} from '@wisp/contracts';
import {useState} from 'react';

import {useCreateTag, useGetTags} from '@/features/banking/api/use-notes-and-tags';
import {pageLanded} from '@/utils/page-changes';

import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {TagFields} from './tag-fields';
import {useTagFailure} from './use-tag-failure';

const CREATE_FAILED = "Couldn't create the tag. Try again.";

export function NewTag() {
  const {isLive, toTags} = useOrganizeForm();
  const {tags} = useGetTags();
  const {createTag, isPending} = useCreateTag({failsInPlace: true, savesChange: true});
  const [name, setName] = useState('');
  const [chosenColor, setChosenColor] = useState<TagColor>();
  const color = chosenColor ?? nextTagColor(tags?.map((tag) => tag.color) ?? []);
  const failure = useTagFailure(CREATE_FAILED, [name, chosenColor]);

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) return failure.refuseEmpty();
    const reportFailure = failure.attempt();
    setChosenColor(color);
    try {
      await createTag({name: trimmed, color});
      await pageLanded();
      if (isLive()) toTags();
    } catch (error) {
      reportFailure(error);
    }
  };

  return (
    <>
      <TagFields
        autoFocus
        draft={{name, color}}
        busy={isPending}
        problem={failure.nameProblem}
        onName={(next) => {
          setName(next);
          failure.clearName();
        }}
        onColor={setChosenColor}
        onSubmit={() => void create()}
      />
      <StepFoot
        failure={failure.inPlace}
        busy={isPending}
        busyLabel='Creating…'
        onCommit={() => void create()}
      >
        Create tag
      </StepFoot>
    </>
  );
}
