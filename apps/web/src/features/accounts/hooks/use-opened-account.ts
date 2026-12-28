import {useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {useListedRow} from '@/hooks/use-listed-row';
import {withoutOpener} from '@/hooks/use-shown-entry';
import {holdPageScroll, keepInPlace, keepRowInView} from '@/utils/page-scroller';

declare module '@tanstack/react-router' {
  interface HistoryState {
    accountOpenedAt?: number;
    isFromHome?: boolean;
  }
}

export const accountRow = (accountId: string) => `account-row-${accountId}`;

const ROWS = 'main [data-testid^="account-row-"]';

type View = {accountId?: string; range?: '3m' | 'all'; day?: string};

export function useOpenedAccount({accountId, range, day}: View) {
  const navigate = useNavigate({from: '/accounts/'});
  const router = useRouter();
  const {remember, rowOrNearest, buttonOf} = useListedRow(ROWS, accountId && accountRow(accountId));
  const shown = useRef<View>({});
  const lastOpened = useRef<string>(undefined);

  const returnFocus = useCallback(() => {
    const id = lastOpened.current;
    if (id) rowOrNearest(accountRow(id))?.focus({preventScroll: true});
  }, [rowOrNearest]);

  useEffect(() => {
    const before = shown.current;
    shown.current = {accountId, range, day};
    if (accountId) lastOpened.current = accountId;
    if (!before.accountId || accountId) return;
    returnFocus();
    if (before.range === range && before.day === day) return;
    void navigate({
      search: (prev) => ({...prev, range: before.range, day: before.day}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  }, [accountId, range, day, navigate, returnFocus]);

  const openAccount = (id: string) => {
    const row = accountRow(id);
    const button = buttonOf(row);
    remember(row);
    if (button) keepInPlace(button);
    const {__TSR_index: index} = router.history.location.state;
    void navigate({
      search: (prev) => ({...prev, accountId: id}),
      state: accountId ? withoutOpener : {accountOpenedAt: index + 1},
      replace: Boolean(accountId),
      resetScroll: false,
    });
  };

  const closeAccount = () => {
    const {location} = router.state;
    if (!accountId || location.search.accountId !== accountId) return;
    keepRowInView(ROWS, buttonOf(accountRow(accountId)));
    const {accountOpenedAt, __TSR_index: index} = location.state;
    if (accountOpenedAt !== undefined) {
      holdPageScroll();
      return router.history.go(accountOpenedAt - 1 - index);
    }
    void navigate({
      search: (prev) => ({...prev, accountId: undefined}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  };

  return {openAccount, closeAccount, returnFocus};
}
