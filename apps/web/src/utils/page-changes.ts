import type {AnyRouter, RouterHistory} from '@tanstack/react-router';

const LONGEST_STEP_WAIT = 1000;

let isUnderWay = () => false;
const waiting = new Set<() => void>();

function tellWaiting() {
  if (isUnderWay()) return;
  const landed = [...waiting];
  waiting.clear();
  for (const act of landed) act();
}

export function followPageChanges(router: {
  history: RouterHistory;
  subscribe: AnyRouter['subscribe'];
  state: Pick<AnyRouter['state'], 'resolvedLocation'>;
}) {
  const {history} = router;
  let askedStep: ReturnType<typeof setTimeout> | undefined;
  const endStep = () => {
    clearTimeout(askedStep);
    askedStep = undefined;
  };
  const beginStep = () => {
    endStep();
    askedStep = setTimeout(() => {
      endStep();
      tellWaiting();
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
  router.subscribe('onResolved', tellWaiting);
  isUnderWay = () =>
    askedStep !== undefined ||
    router.state.resolvedLocation?.state.__TSR_key !== history.location.state.__TSR_key;
}

export const isPageChanging = () => isUnderWay();

export const oncePageLands = (act: () => void) => void waiting.add(act);
