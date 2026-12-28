import {useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {useHistoryStepBack} from '@/hooks/use-history-step-back';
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

export const mixRow = (accountId: string) => `account-mix-${accountId}`;

const ROWS = 'main [data-testid^="account-row-"]';

type View = {accountId?: string; range?: '3m' | 'all'; day?: string};

const accountIn = (location: {search: View} | undefined) => location?.search.accountId;

export function useOpenedAccount({accountId, range, day}: View) {
  const navigate = useNavigate({from: '/accounts/'});
  const router = useRouter();
  const {remember, rowOrNearest, buttonOf} = useListedRow(ROWS, accountId && accountRow(accountId));
  const {stepBackBefore} = useHistoryStepBack();
  const shown = useRef<View>({});
  const lastOpened = useRef<string>(undefined);
  const openedInMix = useRef<string>(undefined);

  const returnFocus = useCallback(() => {
    const id = lastOpened.current;
    const isOpenAgain = accountIn(router.state.location) !== undefined;
    if (!id || isOpenAgain) return;
    const inMix = openedInMix.current === id ? buttonOf(mixRow(id)) : null;
    (inMix ?? rowOrNearest(accountRow(id)))?.focus({preventScroll: true});
  }, [router, rowOrNearest, buttonOf]);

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

  useEffect(
    () =>
      router.subscribe('onBeforeLoad', ({fromLocation, toLocation, pathChanged}) => {
        const closing = accountIn(fromLocation);
        if (pathChanged || !closing || accountIn(toLocation)) return;
        const isFromMix = openedInMix.current === closing;
        keepRowInView(ROWS, isFromMix ? null : rowOrNearest(accountRow(closing)));
        holdPageScroll();
      }),
    [router, rowOrNearest],
  );

  const openAccount = (id: string, from: 'list' | 'mix' = 'list') => {
    const row = accountRow(id);
    const button = from === 'list' ? buttonOf(row) : null;
    openedInMix.current = from === 'mix' ? id : undefined;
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
    const {accountOpenedAt} = location.state;
    if (accountOpenedAt !== undefined) return stepBackBefore(accountOpenedAt);
    void navigate({
      search: (prev) => ({...prev, accountId: undefined}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  };

  return {openAccount, closeAccount, returnFocus};
}
