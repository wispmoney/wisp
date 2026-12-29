import {type HistoryState, useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import type {
  BankTransactionSearchParams,
  OrganizeStep,
} from '@/features/banking/types/bank-transaction';
import {pageLanded} from '@/utils/page-changes';

declare module '@tanstack/react-router' {
  interface HistoryState {
    organizeOpenedAt?: number;
    organizeStepped?: boolean;
  }
}

export type Organizing = {step: OrganizeStep; tag?: string; into?: string};

const STEP_BEFORE: Partial<Record<OrganizeStep, OrganizeStep>> = {
  'new-tag': 'tags',
  'edit-tag': 'tags',
  'merge-tag': 'edit-tag',
  'delete-tag': 'edit-tag',
};

const NEEDS_TAG: readonly OrganizeStep[] = ['edit-tag', 'merge-tag', 'delete-tag'];

export function organizingIn({
  organize,
  tag,
  into,
}: Pick<BankTransactionSearchParams, 'organize' | 'tag' | 'into'>): Organizing | null {
  if (!organize) return null;
  if (!NEEDS_TAG.includes(organize)) return {step: organize};
  if (!tag) return {step: 'tags'};
  return organize === 'merge-tag' && into !== tag
    ? {step: organize, tag, into}
    : {step: organize, tag};
}

export function stepBefore({step, tag, into}: Organizing): Organizing | null {
  if (into) return {step, tag};
  const before = STEP_BEFORE[step];
  if (!before) return null;
  return before === 'tags' ? {step: before} : {step: before, tag};
}

const inAddress = (to: Organizing | null) => ({organize: to?.step, tag: to?.tag, into: to?.into});

export function useOrganize(shown: Organizing | null) {
  const navigate = useNavigate({from: '/transactions/'});
  const {history} = useRouter();
  const entry = useRouterState({select: ({location}) => location.state.__TSR_key});
  const leaving = useRef<object | null>(null);
  useEffect(() => {
    leaving.current = null;
  }, [entry]);

  const move = (
    to: Organizing | null,
    {replace, state}: {replace: boolean; state: Partial<HistoryState>},
  ) => {
    void navigate({
      search: (prev) => ({...prev, ...inAddress(to)}),
      state: ({transactionOpenedAt, organizeOpenedAt, organizeStepped}) => ({
        transactionOpenedAt,
        organizeOpenedAt,
        organizeStepped,
        ...state,
      }),
      replace,
      resetScroll: false,
    });
  };
  const once = (act: () => void) => {
    if (leaving.current) return;
    leaving.current = {};
    act();
  };
  const goBack = (steps: number) => {
    const asked = leaving.current;
    history.go(-steps);
    void pageLanded().then(() => {
      if (leaving.current === asked) leaving.current = null;
    });
  };
  const backTo = (index: number) => goBack(history.location.state.__TSR_index - index);

  return {
    open: (step: 'categories' | 'tags') =>
      move(
        {step},
        {
          replace: false,
          state: {organizeOpenedAt: history.location.state.__TSR_index + 1},
        },
      ),
    goTo: (to: Organizing) =>
      once(() => move(to, {replace: false, state: {organizeStepped: true}})),
    back: () =>
      once(() => {
        if (history.location.state.organizeStepped) goBack(1);
        else move(shown && stepBefore(shown), {replace: true, state: {}});
      }),
    toTags: () =>
      once(() => {
        const {organizeOpenedAt} = history.location.state;
        if (organizeOpenedAt !== undefined) backTo(organizeOpenedAt);
        else move({step: 'tags'}, {replace: true, state: {organizeStepped: undefined}});
      }),
    close: () =>
      once(() => {
        const {organizeOpenedAt} = history.location.state;
        if (organizeOpenedAt !== undefined) backTo(organizeOpenedAt - 1);
        else move(null, {replace: true, state: {organizeStepped: undefined}});
      }),
  };
}
