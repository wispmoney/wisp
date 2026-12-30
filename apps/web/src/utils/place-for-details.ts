import type {HistoryState} from '@tanstack/react-router';

import {
  ALL_RECURRING,
  type DetailsKind,
  OWN_PAGES,
  type Search,
  detailsNamed,
  isOwnPage,
  nameOfDetails,
  ownDetails,
} from './details-address';

type Place = {to: string; search: Search; state: HistoryState};

const VIEWS: unknown[] = ['all', 'changes', 'hidden'];

function placeOfLinkedSteps(path: string, search: Search): Place | undefined {
  if (search.open || !isOwnPage('recurring', path)) return undefined;
  const {view, series, payment, ...page} = search;
  const named = (kind: DetailsKind, id: unknown) =>
    typeof id === 'string' && detailsNamed(`${kind}.${id}`) ? `${kind}.${id}` : undefined;
  const all = VIEWS.includes(view) ? named('allRecurring', ALL_RECURRING) : undefined;
  const recurring = named('recurring', series);
  const below = [all, recurring, named('transaction', payment)].filter(
    (name) => name !== undefined,
  );
  const open = below.pop();
  if (!recurring || below.length === 0) return undefined;
  const first = all ? {...page, view} : {...page, series};
  return {
    to: OWN_PAGES.recurring.to,
    search: {...first, open},
    state: {
      details: {
        first: {kind: all ? 'allRecurring' : 'recurring', search: first},
        below,
        linked: below.length,
      },
    },
  };
}

export function placeForDetails(
  {pathname, search, state}: {pathname: string; search: Search; state: HistoryState},
  isWide: boolean,
): Place | undefined {
  const open = detailsNamed(search.open);
  if (!open) return placeOfLinkedSteps(pathname, search);
  const {details} = state;
  if (!details) {
    const {to, parameter} = OWN_PAGES[open.kind];
    return {to, search: {[parameter]: open.id}, state: {}};
  }
  const {first} = details;
  const {to} = OWN_PAGES[first.kind];
  if (!isWide || isOwnPage(first.kind, pathname)) return undefined;
  const isFirst = nameOfDetails(open) === nameOfDetails(ownDetails(to, first.search) ?? open);
  return {to, search: {...first.search, open: isFirst ? undefined : search.open}, state};
}
