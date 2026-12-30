import {useRouter} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useChangePage} from '@/hooks/use-change-page';
import {useHistoryStepBack} from '@/hooks/use-history-step-back';
import {withoutOpener} from '@/hooks/use-shown-entry';

import {accountRow} from './use-opened-account';

declare module '@tanstack/react-router' {
  interface HistoryState {
    joinOpenedAt?: number;
  }
}

export function useJoinReview(joinFor: string | undefined) {
  const changePage = useChangePage<'/accounts/'>();
  const router = useRouter();
  const asked = useRef<string>(undefined);
  const {stepBackBefore} = useHistoryStepBack();
  useEffect(() => {
    if (joinFor) asked.current = joinFor;
  }, [joinFor]);

  const review = (connectionId: string) => {
    const {__TSR_index: index, joinOpenedAt} = router.history.location.state;
    return changePage({
      search: (prev) => ({...prev, accountId: undefined, open: undefined, join: connectionId}),
      state: {joinOpenedAt: joinFor ? joinOpenedAt : index + 1},
      replace: Boolean(joinFor),
      resetScroll: false,
    });
  };

  const leaveReview = () => {
    const {location} = router.state;
    if (!joinFor || location.search.join !== joinFor) return;
    const {joinOpenedAt} = location.state;
    if (joinOpenedAt !== undefined) return stepBackBefore(joinOpenedAt);
    void changePage({
      search: (prev) => ({...prev, join: undefined}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  };

  const reviewOpener = (accountIds: string[]) => {
    const line = document.querySelector<HTMLElement>(
      `[data-join-review='${CSS.escape(asked.current ?? '')}']`,
    );
    const rows = accountIds.map((id) =>
      document.querySelector<HTMLElement>(
        `main [data-testid='${CSS.escape(accountRow(id))}'] button`,
      ),
    );
    return line ?? rows.find((row) => row !== null) ?? null;
  };

  return {review, leaveReview, reviewOpener};
}
