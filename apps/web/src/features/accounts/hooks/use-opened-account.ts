import {useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useEffectEvent, useRef} from 'react';

import type {BalanceRange} from '@/features/banking/utils/balance-range';
import {useChangePage} from '@/hooks/use-change-page';
import {useHistoryStepBack} from '@/hooks/use-history-step-back';
import {useListedRow} from '@/hooks/use-listed-row';
import {useShownEntry, withoutOpener} from '@/hooks/use-shown-entry';
import {
  bringIntoView,
  holdPageScroll,
  isPartlyInView,
  keepInPlace,
  keepRowInView,
} from '@/utils/page-scroller';

declare module '@tanstack/react-router' {
  interface HistoryState {
    accountOpenedAt?: number;
    isAccountFromMix?: boolean;
  }
}

export const accountRow = (accountId: string) => `account-row-${accountId}`;

export const mixRow = (accountId: string) => `account-mix-${accountId}`;

const ROWS = 'main [data-testid^="account-row-"]';

type View = {accountId?: string; join?: string; range?: Exclude<BalanceRange, '1y'>; day?: string};

const accountIn = (location: {search: View} | undefined) => location?.search.accountId;

export function useOpenedAccount(
  {accountId, range, day}: View,
  joinedInto: string | null | undefined,
) {
  const navigate = useNavigate({from: '/accounts/'});
  const changePage = useChangePage<'/accounts/'>();
  const router = useRouter();
  const {remember, rowOrNearest, buttonOf} = useListedRow(ROWS, accountId && accountRow(accountId));
  const {stepBackBefore} = useHistoryStepBack();
  const shown = useRef<View>({});
  const {isAccountFromMix: isFromMix} = useShownEntry();
  const lastOpened = useRef<{id: string; isFromMix?: boolean}>(undefined);

  const returnFocus = useCallback(() => {
    const {location} = router.state;
    const isPanelTaken = accountIn(location) !== undefined || location.search.join;
    if (!lastOpened.current || isPanelTaken) return;
    const {id, isFromMix} = lastOpened.current;
    const inMix = isFromMix ? buttonOf(mixRow(id)) : null;
    const row = inMix ?? rowOrNearest(accountRow(id));
    row?.focus({preventScroll: true});
    if (isFromMix && row && (inMix || !isPartlyInView(row))) bringIntoView(row);
  }, [router, rowOrNearest, buttonOf]);

  useEffect(() => {
    const before = shown.current;
    shown.current = {accountId, range, day};
    if (accountId) lastOpened.current = {id: accountId, isFromMix};
    if (!before.accountId || accountId) return;
    returnFocus();
    if (before.range === range && before.day === day) return;
    void navigate({
      search: (prev) => ({...prev, range: before.range, day: before.day}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  }, [accountId, isFromMix, range, day, navigate, returnFocus]);

  useEffect(
    () =>
      router.subscribe('onBeforeLoad', ({fromLocation, toLocation, pathChanged}) => {
        const closing = accountIn(fromLocation);
        if (pathChanged || !closing || accountIn(toLocation)) return;
        const {isAccountFromMix} = fromLocation!.state;
        const row = isAccountFromMix ? null : rowOrNearest(accountRow(closing));
        if (row?.closest(ROWS) && isPartlyInView(row)) row.scrollIntoView({block: 'nearest'});
        keepRowInView(ROWS, row);
        holdPageScroll();
      }),
    [router, rowOrNearest],
  );

  const openAccount = (id: string, from: 'list' | 'mix' = 'list') => {
    const row = accountRow(id);
    const button = from === 'list' ? buttonOf(row) : null;
    remember(row);
    if (button) keepInPlace(button);
    const {__TSR_index: index} = router.history.location.state;
    void changePage({
      search: (prev) => ({...prev, accountId: id, join: undefined}),
      state: (prev) => ({
        ...(accountId ? withoutOpener(prev) : {accountOpenedAt: index + 1}),
        isAccountFromMix: from === 'mix',
      }),
      replace: Boolean(accountId),
      resetScroll: false,
    });
  };

  const closeAccount = () => {
    const {location} = router.state;
    if (!accountId || location.search.accountId !== accountId) return;
    const {accountOpenedAt} = location.state;
    if (accountOpenedAt !== undefined) return stepBackBefore(accountOpenedAt);
    void changePage({
      search: (prev) => ({...prev, accountId: undefined}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  };

  const followJoin = useEffectEvent((into: string | null) => {
    if (into === null) return closeAccount();
    void navigate({
      search: (prev) => ({...prev, accountId: into}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });
  });
  useEffect(() => {
    if (joinedInto !== undefined) followJoin(joinedInto);
  }, [joinedInto]);

  return {openAccount, closeAccount, returnFocus};
}
