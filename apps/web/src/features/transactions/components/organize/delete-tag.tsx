import type {TagWithCount} from '@wisp/contracts';

import {FailedLoad} from '@/components/core/failed-load';
import {useDeleteTag} from '@/features/banking/api/use-notes-and-tags';
import {useFormFailure} from '@/hooks/use-form-failure';

import {transactionCount} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {TAGS_FAILED, failureTextOf, useFreshTags, useTagWrite} from './use-tag-write';

const DELETE_FAILED = "Couldn't delete the tag. Try again.";
const textOf = failureTextOf(DELETE_FAILED);

export function DeleteTag({tag}: {tag: TagWithCount}) {
  const {isLive} = useOrganizeForm();
  const {deleteTag} = useDeleteTag();
  const failure = useFormFailure(DELETE_FAILED, tag.id, {isLive, textOf});
  const {send, isWriting, busy, waits} = useTagWrite({
    id: tag.id,
    action: 'delete',
    failure,
    said: `Deleted ${tag.name}`,
    mayBeDone: failure.mayHaveSaved,
  });
  const {countOf, failure: countFailure} = useFreshTags(waits);
  const count = countOf(tag.id);

  const name = <bdi className='font-medium'>{tag.name}</bdi>;
  return (
    <>
      <p className='pt-1 pb-3 font-text text-copy text-balance wrap-anywhere text-ink'>
        {count === 0 ? (
          <>No transactions have {name}.</>
        ) : (
          <>
            {name} will be removed from{' '}
            {count === undefined ? '… transactions' : transactionCount(count)}, also in hidden
            accounts. The transactions stay.
          </>
        )}
      </p>
      {countFailure && <FailedLoad size='line' title={TAGS_FAILED} failure={countFailure} />}
      <StepFoot
        negative
        failure={failure.inPlace}
        busy={isWriting}
        busyLabel='Deleting…'
        disabled={busy}
        locked={count === undefined}
        onCommit={() => void send(() => deleteTag(tag.id))}
      >
        Delete tag
      </StepFoot>
    </>
  );
}
