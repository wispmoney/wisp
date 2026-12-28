let hasMoved = false;

export const hasBrowserMovedPage = () => hasMoved;

export function noticeBrowserMovedPage(router: {
  history: {subscribe: (listen: (change: {action: {type: string}}) => void) => unknown};
}) {
  window.addEventListener('popstate', (event) => (hasMoved = event.hasUAVisualTransition), true);
  router.history.subscribe(({action}) => {
    if (action.type === 'PUSH' || action.type === 'REPLACE') hasMoved = false;
  });
}
