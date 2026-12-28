import type {AnyRoute, RouteComponent} from '@tanstack/react-router';
import {createElement} from 'react';

import {useAmountsHidden} from './hidden-amounts';

function redrawnWithAmounts(Page: RouteComponent): RouteComponent {
  const Redrawn = () => {
    useAmountsHidden();
    return createElement(Page);
  };
  return Object.assign(Redrawn, {preload: Page.preload});
}

// apps/web/docs/frontend-conventions.md, "Hidden amounts": a page draws again in place when the choice changes.
export function redrawPagesWithAmounts({routesById}: {routesById: object}) {
  for (const route of Object.values<AnyRoute>({...routesById})) {
    const {component} = route.options as {component?: RouteComponent};
    if (component) route.update({component: redrawnWithAmounts(component)});
  }
}
