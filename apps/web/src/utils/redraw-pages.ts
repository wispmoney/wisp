import type {AnyRoute, RouteComponent} from '@tanstack/react-router';
import {createElement} from 'react';

import {useAmountsHidden} from './hidden-amounts';

function redrawnWithAmounts(Page: RouteComponent): RouteComponent {
  const Redrawn = () => {
    useAmountsHidden();
    return createElement(Page);
  };
  // TanStack Router: a page drops its preload once its code has loaded; while it has one, every navigation waits for it.
  return Object.defineProperty(Redrawn, 'preload', {get: () => Page.preload});
}

// apps/web/docs/frontend-conventions.md, "Hidden amounts": a page draws again in place when the choice changes.
export function redrawPagesWithAmounts({routesById}: {routesById: object}) {
  for (const route of Object.values<AnyRoute>({...routesById})) {
    const {component} = route.options as {component?: RouteComponent};
    if (component) route.update({component: redrawnWithAmounts(component)});
  }
}
