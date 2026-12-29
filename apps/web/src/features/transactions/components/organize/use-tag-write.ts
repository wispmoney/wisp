import {TAG_ERROR_MESSAGES, type Tag} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {notice} from '@/components/core/notice';
import {tagIsGone, useGetTags, useTagChanging} from '@/features/banking/api/use-notes-and-tags';
import type {useFormFailure} from '@/hooks/use-form-failure';
import {pageLanded} from '@/utils/page-changes';

import {useOrganizeForm} from './organize-form';

export const NOT_FOUND = TAG_ERROR_MESSAGES.tag_not_found;

export const failureTextOf = (otherFailure: string) => (error: unknown) =>
  tagIsGone(error) ? NOT_FOUND : otherFailure;

export function useWhenGone(id: Tag['id'], leave: () => void, {waits = false} = {}) {
  const {isLive} = useOrganizeForm();
  const {tags} = useGetTags();
  const isGone = !waits && tags !== undefined && !tags.some((tag) => tag.id === id);
  const onGone = useEffectEvent(() => {
    if (isLive()) leave();
  });
  useEffect(() => {
    if (isGone) onGone();
  }, [isGone]);
}

export function useTagWrite({
  id,
  action,
  failure,
  said,
  mayBeDone = () => false,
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
  const finish = async () => {
    await pageLanded();
    if (isLive()) toTags(said);
    else if (said) notice(said);
  };
  useWhenGone(id, () => (mayBeDone() ? void finish() : toTags(NOT_FOUND)), {waits});

  const send = async (write: () => Promise<unknown>) => {
    const reportFailure = failure.attempt();
    setSending(true);
    try {
      await write();
      await finish();
    } catch (error) {
      setSending(false);
      reportFailure(error);
    }
  };
  return {send, isWriting, busy, waits};
}
