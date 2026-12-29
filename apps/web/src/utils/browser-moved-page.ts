let hasMoved = false;

export const hasBrowserMovedPage = () => hasMoved;

type WithHistory = {
  history: {subscribe: (listen: (change: {action: {type: string}}) => void) => unknown};
};

export function noticeBrowserMovesBefore<Router extends WithHistory>(start: () => Router) {
  window.addEventListener('popstate', (event) => (hasMoved = event.hasUAVisualTransition), true);
  const router = start();
  router.history.subscribe(({action}) => {
    if (action.type === 'PUSH') hasMoved = false;
  });
  return router;
}
