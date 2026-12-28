import {useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useEffectEvent, useRef} from 'react';

import {holdPageScroll} from '@/utils/page-scroller';

import {withoutOpener} from './use-shown-entry';

declare module '@tanstack/react-router' {
  interface HistoryState {
    backSteps?: number;
  }
}

type BackSteps = {
  open: number;
  isWaiting: boolean;
  closeTo: (open: number) => 'closed' | 'stays';
};

export function useBackSteps({open, isWaiting, closeTo}: BackSteps) {
  const {history} = useRouter();
  const navigate = useNavigate();
  const entry = useRouterState({select: ({location}) => location.state.__TSR_key});
  const inHistory = useRef(0);
  const isMoving = useRef(false);

  useEffect(
    () =>
      history.subscribe(({action}) => {
        if (action.type === 'BACK' && inHistory.current > 0) holdPageScroll();
      }),
    [history],
  );

  const follow = useEffectEvent(() => {
    const {backSteps: steps = 0} = history.location.state;
    const wentBack = steps < inHistory.current;
    inHistory.current = steps;
    if (wentBack && steps < open && closeTo(steps) === 'closed') return;
    if (steps === open) return;
    isMoving.current = true;
    if (steps > open) {
      inHistory.current = open;
      holdPageScroll();
      history.go(open - steps);
      return;
    }
    inHistory.current = steps + 1;
    void navigate({
      to: '.',
      search: (previous) => previous,
      state: (previous) => ({...withoutOpener(previous), backSteps: steps + 1}),
      resetScroll: false,
    });
  });
  useEffect(() => {
    isMoving.current = false;
  }, [entry]);
  useEffect(() => {
    if (!isWaiting && !isMoving.current) follow();
  }, [entry, open, isWaiting]);
}
