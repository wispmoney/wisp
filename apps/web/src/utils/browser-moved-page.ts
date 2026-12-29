import type {RouterHistory} from '@tanstack/react-router';

let hasMoved = false;

export const hasBrowserMovedPage = () => hasMoved;

export function noticeBrowserMovesBefore<Router>(start: () => Router) {
  window.addEventListener('popstate', (event) => (hasMoved = event.hasUAVisualTransition), true);
  return start();
}

export function forgetBrowserMoveAtNextStep(router: {
  history: RouterHistory;
  state: {status: 'pending' | 'idle'};
}) {
  router.history.subscribe(({action}) => {
    const isLoading = router.state.status === 'pending';
    if (action.type === 'PUSH' || (action.type === 'REPLACE' && !isLoading)) hasMoved = false;
  });
}
