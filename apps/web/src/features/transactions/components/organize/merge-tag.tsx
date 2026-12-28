import type {TagWithCount} from '@wisp/contracts';
import {useState} from 'react';

import {FailedLineRoom, FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {SearchList} from '@/components/core/search-list';
import {useMergeTag, useTransactionsWithBoth} from '@/features/banking/api/use-notes-and-tags';
import {useTagOptions} from '@/features/banking/api/use-tag-options';
import {TagLabel} from '@/features/banking/components/tag-label';
import {useFormFailure} from '@/hooks/use-form-failure';

import {transactionCount} from '../../utils/lines';
import {useOrganizeForm} from './organize-form';
import {StepFoot} from './step-foot';
import {NOT_FOUND, failureTextOf, useTagWrite, useWhenGone} from './use-tag-write';

const MERGE_FAILED = "Couldn't merge the tags. Try again.";
const textOf = failureTextOf(MERGE_FAILED);
const BOTH_FAILED = "Couldn't count the transactions that have both tags. You can still merge";

const WholeCount = ({count}: {count: number}) => (
  <span className='whitespace-nowrap'>{transactionCount(count)}</span>
);

function Result({
  isCounting,
  count,
  most,
}: {
  isCounting: boolean;
  count: number | undefined;
  most: number;
}) {
  return (
    <span className='whitespace-nowrap'>
      <HoldRoom as='text' room={[transactionCount(most)]}>
        {isCounting && <WordBone words={transactionCount(most)} />}
        {!isCounting && (count === undefined ? 'Not counted' : transactionCount(count))}
      </HoldRoom>
    </span>
  );
}

export function ChooseMergeTarget({tag}: {tag: TagWithCount}) {
  const {goTo, toTags, said} = useOrganizeForm();
  const {options, answer} = useTagOptions();
  useWhenGone(tag.id, () => toTags(NOT_FOUND));
  return (
    <SearchList
      leadsOn
      label='Find tag'
      line={said && <span role='status'>{said}</span>}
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

function Shared({
  count,
  failure,
}: Pick<ReturnType<typeof useTransactionsWithBoth>, 'count' | 'failure'>) {
  if (count === undefined)
    return failure && <FailedLoad size='line' isInRow title={BOTH_FAILED} failure={failure} />;
  if (count === 0) return null;
  return (
    <p className='font-text text-detail text-ink-soft'>
      {transactionCount(count)} {count === 1 ? 'has' : 'have'} both tags.
    </p>
  );
}

export function MergeTag({tag, target}: {tag: TagWithCount; target: TagWithCount}) {
  const {backToTargets, isLive} = useOrganizeForm();
  const {mergeTag, unconfirmed} = useMergeTag();
  const failure = useFormFailure(MERGE_FAILED, target.id, {isLive, textOf});
  const {send, isWriting, busy, waits} = useTagWrite({
    id: tag.id,
    action: 'merge',
    failure,
    said: `Merged ${tag.name} into ${target.name}`,
    mayBeDone: () => unconfirmed !== undefined,
  });
  useWhenGone(target.id, () => backToTargets(NOT_FOUND), {waits});
  const hasTransactions = tag.transactionCount > 0;
  const both = useTransactionsWithBoth(hasTransactions ? [tag, target] : null);
  const count = mergedCount(tag, target, both.count);
  const live = {tag, target, both, count};
  const [sent, setSent] = useState(live);
  const shown = waits ? sent : live;

  return (
    <>
      <div className='pt-1 pb-3'>
        <PropertyRow
          labelYields
          label={<TagLabel tag={shown.tag} size='choice' />}
          value={
            <span>
              <WholeCount count={shown.tag.transactionCount} />
              <span className='block text-detail text-ink-quiet'>Will be deleted</span>
            </span>
          }
        />
        <PropertyRow
          labelYields
          label={<TagLabel tag={shown.target} size='choice' />}
          value={<WholeCount count={shown.target.transactionCount} />}
        />
        <PropertyGroup title='After merging'>
          <PropertyRow
            labelYields
            label={<TagLabel tag={shown.target} size='choice' />}
            value={
              <Result
                isCounting={shown.both.isLoading}
                count={shown.count}
                most={shown.tag.transactionCount + shown.target.transactionCount}
              />
            }
          />
        </PropertyGroup>
        {shown.tag.transactionCount > 0 && (
          <HoldRoom room={[<FailedLineRoom key='failed' title={BOTH_FAILED} />]}>
            <Shared {...shown.both} />
          </HoldRoom>
        )}
      </div>
      <StepFoot
        failure={failure.inPlace}
        busy={isWriting}
        busyLabel='Merging…'
        disabled={busy || both.isFirstCount}
        onCommit={() => {
          setSent(live);
          void send(() => mergeTag({id: tag.id, into: target}));
        }}
      >
        Merge tags
      </StepFoot>
    </>
  );
}
