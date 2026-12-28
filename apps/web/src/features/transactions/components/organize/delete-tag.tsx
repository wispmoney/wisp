import type {TagWithCount} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {notice} from '@/components/core/notice';
import {useDeleteTag, useGetTags, useTagChanging} from '@/features/banking/api/use-notes-and-tags';
import {useFormFailure} from '@/hooks/use-form-failure';

import {countLabel} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';

const DELETE_FAILED = "Couldn't delete the tag. Try again.";

export function DeleteTag({tag}: {tag: TagWithCount}) {
  const {isLive, toTags} = useOrganizeForm();
  const {deleteTag} = useDeleteTag();
  const isDeleting = useTagChanging(tag.id, 'delete');
  const busy = useTagChanging(tag.id);
  const {tags} = useGetTags();
  const {transactionCount} = tags?.find(({id}) => id === tag.id) ?? tag;
  const failure = useFormFailure(DELETE_FAILED, tag.id, {isLive});

  const [sending, setSending] = useState(false);
  const finish = () => {
    const said = `Deleted ${tag.name}`;
    if (isLive()) toTags(said);
    else notice(said);
  };
  const isGone = tags !== undefined && !tags.some(({id}) => id === tag.id);
  const leave = useEffectEvent(() => {
    if (failure.mayHaveSaved()) finish();
    else toTags();
  });
  useEffect(() => {
    if (isGone && !isDeleting && !sending) leave();
  }, [isGone, isDeleting, sending]);

  const remove = async () => {
    const reportFailure = failure.attempt();
    setSending(true);
    try {
      await deleteTag(tag.id);
      finish();
    } catch (error) {
      setSending(false);
      reportFailure(error);
    }
  };

  const name = <bdi className='font-medium'>{tag.name}</bdi>;
  return (
    <>
      <p className='pt-1 pb-3 font-text text-copy text-balance wrap-anywhere text-ink'>
        {transactionCount > 0 ? (
          <>
            {name} will be removed from {countLabel(transactionCount)}, also in hidden accounts. The
            transactions stay.
          </>
        ) : (
          <>No transactions have {name}.</>
        )}
      </p>
      <StepFoot
        negative
        failure={failure.inPlace}
        busy={isDeleting}
        busyLabel='Deleting…'
        disabled={busy}
        onCommit={() => void remove()}
      >
        Delete tag
      </StepFoot>
    </>
  );
}
