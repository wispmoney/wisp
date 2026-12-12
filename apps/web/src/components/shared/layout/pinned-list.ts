/**
 * A list whose section labels pin while the page scrolls, with `data-pinned-list` on it: under the phone header,
 * at the top from `md` and under the pinned `PageHeader` from `lg`.
 */
export const PINNED_LIST = '[--pinned-top:3rem] md:max-lg:[--pinned-top:0px]';

/** A section label in a pinned list. */
export const PINNED_LABEL =
  'sticky top-(--pinned-top) z-5 bg-background [@media(max-height:30rem)]:static';
