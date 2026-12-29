import type {AnyRouter, RouterHistory} from '@tanstack/react-router';

const LONGEST_STEP_WAIT = 1000;

let isUnderWay = () => false;
const waiting = new Set<() => void>();

export function tellPageLanded() {
  if (isUnderWay()) return;
  const landed = [...waiting];
  waiting.clear();
  for (const act of landed) act();
}

export function followPageChanges({
  history,
  state,
}: {
  history: RouterHistory;
  state: () => Pick<AnyRouter['state'], 'resolvedLocation'>;
}) {
  let askedStep: ReturnType<typeof setTimeout> | undefined;
  const endStep = () => {
    clearTimeout(askedStep);
    askedStep = undefined;
  };
  const beginStep = () => {
    askedStep ??= setTimeout(() => {
      endStep();
      tellPageLanded();
    }, LONGEST_STEP_WAIT);
  };
  // WebKit: goes back in the history some time after the call that asked for it.
  const {go, back} = history;
  history.go = (...step) => {
    beginStep();
    go(...step);
  };
  history.back = (...step) => {
    beginStep();
    back(...step);
  };
  history.subscribe(endStep);
  isUnderWay = () =>
    askedStep !== undefined ||
    state().resolvedLocation?.state.__TSR_key !== history.location.state.__TSR_key;
}

export const isPageChanging = () => isUnderWay();

export function oncePageLands(act: () => void) {
  waiting.add(act);
  return () => void waiting.delete(act);
}

export const pageLanded = () =>
  new Promise<void>((resolve) => {
    if (isUnderWay()) oncePageLands(resolve);
    else resolve();
  });

export const afterLanding = <Answer>(answer: Promise<Answer>) => answer.finally(pageLanded);
