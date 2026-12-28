import type {TagWithCount} from '@wisp/contracts';

import {useDeleteTag} from '@/features/banking/api/use-notes-and-tags';
import {useFormFailure} from '@/hooks/use-form-failure';

import {transactionCount} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {failureTextOf, useTagWrite} from './use-tag-write';

const DELETE_FAILED = "Couldn't delete the tag. Try again.";
const textOf = failureTextOf(DELETE_FAILED);

export function DeleteTag({tag}: {tag: TagWithCount}) {
  const {isLive} = useOrganizeForm();
  const {deleteTag} = useDeleteTag();
  const failure = useFormFailure(DELETE_FAILED, tag.id, {isLive, textOf});
  const {send, isWriting, busy} = useTagWrite({
    id: tag.id,
    action: 'delete',
    failure,
    said: `Deleted ${tag.name}`,
    mayBeDone: failure.mayHaveSaved,
  });

  const name = <bdi className='font-medium'>{tag.name}</bdi>;
  return (
    <>
      <p className='pt-1 pb-3 font-text text-copy text-balance wrap-anywhere text-ink'>
        {tag.transactionCount > 0 ? (
          <>
            {name} will be removed from {transactionCount(tag.transactionCount)}, also in hidden
            accounts. The transactions stay.
          </>
        ) : (
          <>No transactions have {name}.</>
        )}
      </p>
      <StepFoot
        negative
        failure={failure.inPlace}
        busy={isWriting}
        busyLabel='Deleting…'
        disabled={busy}
        onCommit={() => void send(() => deleteTag(tag.id))}
      >
        Delete tag
      </StepFoot>
    </>
  );
}
