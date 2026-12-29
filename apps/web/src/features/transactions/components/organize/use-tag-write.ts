import {TAG_ERROR_MESSAGES, type Tag} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {notice} from '@/components/core/notice';
import {
  tagIsGone,
  tagsQueryOptions,
  useGetTags,
  useTagChanging,
} from '@/features/banking/api/use-notes-and-tags';
import type {useFormFailure} from '@/hooks/use-form-failure';
import {useFreshAnswer} from '@/hooks/use-fresh-answer';
import {pageLanded} from '@/utils/page-changes';

import {useOrganizeForm} from './organize-form';

export const NOT_FOUND = TAG_ERROR_MESSAGES.tag_not_found;
export const TAGS_FAILED = "Couldn't load your tags";

export const failureTextOf = (otherFailure: string) => (error: unknown) =>
  tagIsGone(error) ? NOT_FOUND : otherFailure;

export function useWhenGone(
  id: Tag['id'],
  leave: () => void,
  {
    waits = false,
    mayBeDone = () => false,
    finish,
  }: {waits?: boolean; mayBeDone?: () => boolean; finish?: () => void} = {},
) {
  const {isLive} = useOrganizeForm();
  const {tags} = useGetTags();
  const isGone = !waits && tags !== undefined && !tags.some((tag) => tag.id === id);
  const onGone = useEffectEvent(async () => {
    if (!isLive()) return;
    await pageLanded();
    if (finish && mayBeDone()) finish();
    else if (isLive()) leave();
  });
  useEffect(() => {
    if (isGone) void onGone();
  }, [isGone]);
}

export function useFreshTags(sending: boolean) {
  const {tags, ...read} = useGetTags();
  const {answer, failure} = useFreshAnswer(
    {...read, data: tags},
    {queryKey: tagsQueryOptions.queryKey, open: true, sending},
  );
  const countOf = (id: Tag['id']) => answer?.find((tag) => tag.id === id)?.transactionCount;
  return {countOf, failure};
}

export function useTagWrite({
  id,
  action,
  failure,
  said,
  mayBeDone,
}: {
  id: Tag['id'];
  action: 'update' | 'merge' | 'delete';
  failure: Pick<ReturnType<typeof useFormFailure>, 'attempt'>;
  said?: string;
  mayBeDone?: () => boolean;
}) {
  const {isLive, toTags} = useOrganizeForm();
  const isWriting = useTagChanging(id, action);
  const busy = useTagChanging(id);
  const [sending, setSending] = useState(false);
  const waits = isWriting || sending;
  const finish = () => {
    if (isLive()) toTags(said);
    else if (said) notice(said);
  };
  useWhenGone(id, () => toTags(NOT_FOUND), {waits, mayBeDone, finish});

  const send = async (write: () => Promise<unknown>) => {
    const reportFailure = failure.attempt();
    setSending(true);
    try {
      await write();
      finish();
    } catch (error) {
      setSending(false);
      reportFailure(error);
    }
  };
  return {send, isWriting, busy, waits};
}
