import {useRouter} from '@tanstack/react-router';
import {useEffect, useRef, useState} from 'react';

import {useChangePage} from '@/hooks/use-change-page';
import {useDetailsSteps} from '@/hooks/use-details';
import {useDetailsPlace} from '@/hooks/use-details-place';
import {useListedRow} from '@/hooks/use-listed-row';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {fromOwnList} from '@/utils/details-trail';
import {
  bringIntoView,
  holdPageScroll,
  isPartlyInView,
  keepInPlace,
  keepRowInView,
} from '@/utils/page-scroller';

declare module '@tanstack/react-router' {
  interface HistoryState {
    isAccountFromMix?: boolean;
  }
}

export const accountRow = (accountId: string) => `account-row-${accountId}`;

export const mixRow = (accountId: string) => `account-mix-${accountId}`;

const ROWS = 'main [data-testid^="account-row-"]';

type Opened = {id: string; isFromMix?: boolean};

const accountIn = (location: {search: {accountId?: string}} | undefined) =>
  location?.search.accountId;

export function useOpenedAccount(accountId: string | undefined, panel: HTMLElement | null) {
  const changePage = useChangePage<'/accounts/'>();
  const {close} = useDetailsSteps();
  const router = useRouter();
  const {remember, rowOrNearest, buttonOf} = useListedRow(ROWS, accountId && accountRow(accountId));
  const {isAccountFromMix: isFromMix} = useShownEntry();
  const [last, setLast] = useState<Opened>();
  if (accountId && (last?.id !== accountId || last.isFromMix !== isFromMix))
    setLast({id: accountId, isFromMix});

  const opener = () => {
    if (!last) return null;
    const inMix = last.isFromMix ? buttonOf(mixRow(last.id)) : null;
    return inMix ?? rowOrNearest(accountRow(last.id)) ?? null;
  };
  useDetailsPlace({panel, opener, close: () => close()});

  const wasOpen = useRef(false);
  const showMixRow = useRef(() => {});
  useEffect(() => {
    showMixRow.current = () => {
      const row = opener();
      if (last?.isFromMix && row) bringIntoView(row);
    };
  });
  useEffect(() => {
    if (wasOpen.current && !accountId) showMixRow.current();
    wasOpen.current = accountId !== undefined;
  }, [accountId]);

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

  return (id: string, from: 'list' | 'mix' = 'list') => {
    const row = accountRow(id);
    const button = from === 'list' ? buttonOf(row) : null;
    remember(row);
    if (button) keepInPlace(button);
    const isOpen = accountId !== undefined;
    void changePage({
      search: (prev) => ({...prev, accountId: id, join: undefined, open: undefined}),
      state: {
        details: fromOwnList(router.history.location.state, isOpen, {
          kind: 'account',
          search: {accountId: id},
        }),
        isAccountFromMix: from === 'mix',
      },
      replace: isOpen,
      resetScroll: false,
    });
  };
}
