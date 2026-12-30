import type {HistoryState} from '@tanstack/react-router';

import {
  DETAILS_KINDS,
  type Details,
  type DetailsTrail,
  OWN_PAGES,
  type Search,
  detailsIn,
  isOwnPage,
  nameOfDetails,
  ownDetails,
} from './details-address';

export function detailsAt(href: string) {
  const {pathname, searchParams} = new URL(href, location.origin);
  return detailsIn(pathname, Object.fromEntries(searchParams));
}

export function withoutDetails<S extends Search>(path: string, search: S): S {
  const own = DETAILS_KINDS.filter((kind) => isOwnPage(kind, path));
  const parameters = own.map((kind) => OWN_PAGES[kind].parameter);
  if (own.includes('allRecurring')) parameters.push('month');
  return {
    ...search,
    open: undefined,
    ...Object.fromEntries(parameters.map((parameter) => [parameter, undefined])),
  };
}

export function shownOnPage(path: string, shown: Search, named: Search): Search | undefined {
  const next: Search = {...withoutDetails(path, shown), ...named, open: undefined};
  const details = ownDetails(path, next);
  if (!details) return undefined;
  const {insteadOf} = OWN_PAGES[details.kind];
  return insteadOf ? {...next, [insteadOf]: undefined} : next;
}

export function withoutLeftDetails<S extends Search>(path: string, before: Search, next: S): S {
  const hadPanel = ownDetails(path, before) !== undefined;
  return hadPanel && !ownDetails(path, next) ? {...next, open: undefined} : next;
}

export function fromOwnList(
  {details, __TSR_index: index}: HistoryState & {__TSR_index: number},
  isOpen: boolean,
  first: DetailsTrail['first'],
): DetailsTrail {
  const start = isOpen ? details?.start : {index, isOwnPage: true};
  return {start: start?.isOwnPage ? start : undefined, first, below: []};
}

export const usedByPerson = (
  {start, ...trail}: DetailsTrail,
  {isReplaced}: {isReplaced: boolean},
): DetailsTrail => ({
  ...trail,
  start: isReplaced && start?.isOwnPage ? start : undefined,
  linked: trail.below.length,
});

export function renamed(
  path: string,
  search: Search,
  trail: DetailsTrail | undefined,
  target: Details,
): {search: Search; details: DetailsTrail} | undefined {
  const shown = detailsIn(path, search);
  if (!shown) return undefined;
  const {parameter} = OWN_PAGES[target.kind];
  const own = {[parameter]: target.id};
  const {first, ...steps} = trail ?? {first: {kind: shown.kind, search}, below: []};
  return {
    search: {...search, ...(search.open ? {open: nameOfDetails(target)} : own)},
    details: {
      ...steps,
      first: steps.below.length > 0 ? first : {...first, search: {...first.search, ...own}},
      session: trail?.session ?? nameOfDetails(shown),
    },
  };
}
