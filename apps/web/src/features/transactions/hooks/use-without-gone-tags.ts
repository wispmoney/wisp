import {useNavigate} from '@tanstack/react-router';
import {useEffect} from 'react';

import {currentTagIds, useCurrentTagIds} from '@/features/banking/api/gone-tags';
import type {BankTransactionSearchParams} from '@/features/banking/types/bank-transaction';

export function useWithoutGoneTags(asked: BankTransactionSearchParams) {
  const navigate = useNavigate({from: '/transactions/'});
  const tagIds = useCurrentTagIds(asked.tagIds);
  const hasGone = tagIds !== asked.tagIds;
  useEffect(() => {
    if (!hasGone) return;
    void navigate({
      search: (prev) => ({...prev, tagIds: currentTagIds(prev.tagIds)}),
      state: true,
      replace: true,
      resetScroll: false,
    });
  }, [hasGone, navigate]);
  return hasGone ? {...asked, tagIds} : asked;
}
