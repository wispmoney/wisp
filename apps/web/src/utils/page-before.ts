import type {AnyRouter, ParsedLocation} from '@tanstack/react-router';

const entries = new Map<number, ParsedLocation>();

const pathOf = ({pathname}: ParsedLocation) => pathname.replace(/(.)\/$/, '$1');

export function rememberPages(router: {subscribe: AnyRouter['subscribe']}) {
  router.subscribe('onBeforeLoad', ({toLocation}) => {
    entries.set(toLocation.state.__TSR_index, toLocation);
  });
}

export function pageBefore(shown: ParsedLocation) {
  let index = shown.state.__TSR_index - 1;
  let before = entries.get(index);
  while (before && pathOf(before) === pathOf(shown)) before = entries.get(--index);
  return before && {index, path: pathOf(before), search: before.search as unknown};
}
