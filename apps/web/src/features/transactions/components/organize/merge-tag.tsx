import type {TagWithCount} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {InlineAction} from '@/components/core/button';
import {FormMessage} from '@/components/core/form-message';
import {WordBone} from '@/components/core/line-bone';
import {notice} from '@/components/core/notice';
import {PropertyRow} from '@/components/core/property-row';
import {SearchList} from '@/components/core/search-list';
import {
  useGetTags,
  useMergeTag,
  useTagChanging,
  useTransactionsWithBoth,
} from '@/features/banking/api/use-notes-and-tags';
import {useTagOptions} from '@/features/banking/api/use-tag-options';
import {TagLabel} from '@/features/banking/components/tag-label';
import {useFormFailure} from '@/hooks/use-form-failure';

import {countLabel} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';

const MERGE_FAILED = "Couldn't merge the tags. Try again.";

export function ChooseMergeTarget({tag}: {tag: TagWithCount}) {
  const {goTo} = useOrganizeForm();
  const {options, answer} = useTagOptions();
  return (
    <SearchList
      leadsOn
      label='Find tag'
      items={options.filter(({value}) => value !== tag.id)}
      empty='No matching tag'
      answer={answer}
      value={null}
      onValueChange={(into) => goTo({step: 'merge-tag', tag: tag.id, into})}
    />
  );
}

function mergedCount(tag: TagWithCount, target: TagWithCount, both: number | undefined) {
  if (tag.transactionCount === 0) return target.transactionCount;
  return both === undefined ? undefined : target.transactionCount + tag.transactionCount - both;
}

export function MergeTag({tag, target}: {tag: TagWithCount; target: TagWithCount}) {
  const {isLive, toTags} = useOrganizeForm();
  const {mergeTag, unconfirmed} = useMergeTag();
  const isMerging = useTagChanging(tag.id, 'merge');
  const busy = useTagChanging(tag.id);
  const {tags} = useGetTags();
  const failure = useFormFailure(MERGE_FAILED, target.id, {isLive});
  const both = useTransactionsWithBoth(tag.transactionCount > 0 ? [tag, target] : null);
  const count = mergedCount(tag, target, both.count);

  const [sending, setSending] = useState(false);
  const finish = () => {
    const said = `Merged ${tag.name} into ${target.name}`;
    if (isLive()) toTags(said);
    else notice(said);
  };
  const isGone = tags !== undefined && !tags.some(({id}) => id === tag.id);
  const leave = useEffectEvent(() => {
    if (unconfirmed) finish();
    else toTags();
  });
  useEffect(() => {
    if (isGone && !isMerging && !sending) leave();
  }, [isGone, isMerging, sending]);

  const merge = async () => {
    const reportFailure = failure.attempt();
    setSending(true);
    try {
      await mergeTag({id: tag.id, into: target});
      finish();
    } catch (error) {
      setSending(false);
      reportFailure(error);
    }
  };

  const result = () => {
    if (both.isLoading) return <WordBone className='w-28' />;
    return count === undefined ? 'Not counted' : countLabel(count);
  };

  return (
    <>
      <div className='pt-1 pb-3'>
        <PropertyRow
          label={<TagLabel tag={tag} size='choice' />}
          value={countLabel(tag.transactionCount)}
        />
        <PropertyRow
          label={<TagLabel tag={target} size='choice' />}
          value={countLabel(target.transactionCount)}
        />
        <PropertyRow label='After merging' value={result()} />
        {both.error && (
          <FormMessage
            message={{
              kind: 'failure',
              text: (
                <>
                  Couldn&apos;t count the transactions that have both tags. You can still merge.{' '}
                  <InlineAction onClick={() => void both.refetch()}>Try again</InlineAction>
                </>
              ),
            }}
          />
        )}
      </div>
      <StepFoot
        failure={failure.inPlace}
        busy={isMerging}
        busyLabel='Merging…'
        disabled={busy || both.isLoading}
        line={
          <>
            {!!both.count &&
              `${countLabel(both.count)} ${both.count === 1 ? 'has' : 'have'} both tags. `}
            <bdi className='text-ink'>{tag.name}</bdi> will be deleted. This also changes
            transactions in hidden accounts.
          </>
        }
        onCommit={() => void merge()}
      >
        Merge tag
      </StepFoot>
    </>
  );
}
