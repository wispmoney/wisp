import type {AnyRouter, ParsedLocation} from '@tanstack/react-router';
import {z} from 'zod';

import {readStorage, writeStorage} from './storage';

const PAGES_BEFORE_KEY = 'wisp-pages-before';
const ENTRIES_KEPT = 50;

const pagesBeforeSchema = z.array(
  z.object({entry: z.string(), index: z.number(), path: z.string(), search: z.unknown()}),
);

type PageBefore = z.infer<typeof pagesBeforeSchema>[number];

const pathOf = ({pathname}: ParsedLocation) => pathname.replace(/(.)\/$/, '$1');

let unsaved: PageBefore[] | null = null;

function savedPages(): PageBefore[] {
  if (unsaved) return unsaved;
  try {
    return pagesBeforeSchema.parse(JSON.parse(readStorage('session', PAGES_BEFORE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

const pageOf = (pages: PageBefore[], {state}: ParsedLocation) =>
  pages.find(({entry}) => entry === state.__TSR_key);

export const pageBefore = (shown: ParsedLocation) => pageOf(savedPages(), shown);

function savePages(pages: PageBefore[] | null) {
  const isSaved = writeStorage('session', PAGES_BEFORE_KEY, pages && JSON.stringify(pages));
  unsaved = isSaved ? null : pages;
}

export const forgetPagesBefore = () => savePages(null);

export function rememberPagesBefore(router: {
  subscribe: AnyRouter['subscribe'];
  options: {context: {isAuthenticated: boolean}};
}) {
  router.subscribe('onBeforeLoad', ({fromLocation: from, toLocation: to}) => {
    const {__TSR_key: entry, __TSR_index: index} = to.state;
    const pages = savedPages();
    if (!from || !entry || index < from.state.__TSR_index || pageOf(pages, to)) return;
    const isReplaced = index === from.state.__TSR_index;
    if (!isReplaced && !router.options.context.isAuthenticated) return;
    const before =
      isReplaced || pathOf(from) === pathOf(to)
        ? pageOf(pages, from)
        : {index: from.state.__TSR_index, path: pathOf(from), search: from.search};
    if (!before) return;
    const kept = isReplaced ? pages.filter((page) => page !== before) : pages;
    const next = [...kept, {...before, entry}].slice(-ENTRIES_KEPT);
    savePages(next);
  });
}
