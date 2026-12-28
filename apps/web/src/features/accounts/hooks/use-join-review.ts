import {useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useRef} from 'react';

import {useHistoryStepBack} from '@/hooks/use-history-step-back';
import {withoutOpener} from '@/hooks/use-shown-entry';

import {accountRow} from './use-opened-account';

declare module '@tanstack/react-router' {
  interface HistoryState {
    joinFor?: string;
    joinOpenedAt?: number;
  }
}

export function useJoinReview() {
  const navigate = useNavigate({from: '/accounts/'});
  const router = useRouter();
  const joinFor = useRouterState({select: ({location}) => location.state.joinFor});
  const asked = useRef<string>(undefined);
  const {stepBackBefore} = useHistoryStepBack();

  const review = (connectionId: string) => {
    asked.current = connectionId;
    const {__TSR_index: index} = router.history.location.state;
    return navigate({
      search: (prev) => ({...prev, accountId: undefined}),
      state: {joinFor: connectionId, joinOpenedAt: index + 1},
      resetScroll: false,
    });
  };

  const leaveReview = () => {
    const {joinOpenedAt} = router.state.location.state;
    if (joinOpenedAt !== undefined) return stepBackBefore(joinOpenedAt);
    void navigate({
      search: (prev) => prev,
      state: (prev) => ({...withoutOpener(prev), joinFor: undefined}),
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

  return {joinFor, review, leaveReview, reviewOpener};
}
