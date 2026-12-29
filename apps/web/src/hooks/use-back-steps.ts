import {useNavigate, useRouter, useRouterState} from '@tanstack/react-router';
import {useEffect, useEffectEvent, useRef} from 'react';

import {holdPageScroll} from '@/utils/page-scroller';
import {readStorage, writeStorage} from '@/utils/storage';

import {withoutOpener} from './use-shown-entry';

declare module '@tanstack/react-router' {
  interface HistoryState {
    backSteps?: number;
  }
}

const LEFT_ENTRIES = 'wisp-left-entries';
const leftEntries = () => readStorage('session', LEFT_ENTRIES)?.split(' ') ?? [];

type BackSteps = {
  open: number;
  isWaiting: boolean;
  closeTo: (open: number) => 'closed' | 'stays';
};

export function useBackSteps({open, isWaiting, closeTo}: BackSteps) {
  const {history} = useRouter();
  const navigate = useNavigate();
  const entry = useRouterState({select: ({location}) => location.state.__TSR_key});
  const page = useRef(history.location.pathname);
  const inHistory = useRef(0);
  const isMoving = useRef(false);
  const shown = useRef(history.location.state);
  const isGoingForward = useRef(false);

  useEffect(
    () =>
      history.subscribe(({action}) => {
        isGoingForward.current = action.type === 'FORWARD';
        if (action.type === 'BACK' && inHistory.current > 0) holdPageScroll();
        const {backSteps, __TSR_key: key} = shown.current;
        if (action.type === 'PUSH' && backSteps && key)
          writeStorage('session', LEFT_ENTRIES, [...leftEntries(), key].join(' '));
      }),
    [history],
  );

  const follow = useEffectEvent(() => {
    if (history.location.pathname !== page.current) return;
    const {backSteps: steps = 0, __TSR_key: key = ''} = history.location.state;
    const wentBack = steps < inHistory.current;
    inHistory.current = steps;
    if (wentBack && steps < open && closeTo(steps) === 'closed') return;
    if (steps === open) return;
    isMoving.current = true;
    if (steps > open) {
      inHistory.current = open;
      if (isGoingForward.current && leftEntries().includes(key)) {
        history.forward();
        return;
      }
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
    shown.current = history.location.state;
  }, [entry, history]);
  useEffect(() => {
    if (!isWaiting && !isMoving.current) follow();
  }, [entry, open, isWaiting]);
}
