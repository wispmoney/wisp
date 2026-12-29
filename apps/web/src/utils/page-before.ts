import type {AnyRouter, ParsedLocation} from '@tanstack/react-router';
import {z} from 'zod';

import {readStorage, writeStorage} from './storage';

const PAGES_BEFORE_KEY = 'wisp-pages-before';
const ENTRIES_KEPT = 50;

const pagesBeforeSchema = z.object({
  accountId: z.string(),
  pages: z.array(
    z.object({entry: z.string(), index: z.number(), path: z.string(), search: z.unknown()}),
  ),
});

type PagesBefore = z.infer<typeof pagesBeforeSchema>;
type PageBefore = PagesBefore['pages'][number];

const pathOf = ({pathname}: ParsedLocation) => pathname.replace(/(.)\/$/, '$1');

let unsaved: PagesBefore | null = null;

function savedPages(): PagesBefore | null {
  if (unsaved) return unsaved;
  try {
    return pagesBeforeSchema.parse(JSON.parse(readStorage('session', PAGES_BEFORE_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

function savePages(saved: PagesBefore | null) {
  const isSaved = writeStorage('session', PAGES_BEFORE_KEY, saved && JSON.stringify(saved));
  unsaved = isSaved ? null : saved;
}

export const forgetPagesBefore = () => savePages(null);

export function forgetPagesOfOthers(accountId: string) {
  if (savedPages()?.accountId !== accountId) forgetPagesBefore();
}

function pagesOf(accountId: string | undefined) {
  const saved = savedPages();
  return saved && saved.accountId === accountId ? saved.pages : [];
}

const pageOf = (pages: PageBefore[], {state}: ParsedLocation) =>
  pages.find(({entry}) => entry === state.__TSR_key);

export const pageBefore = (shown: ParsedLocation, accountId: string | undefined) =>
  pageOf(pagesOf(accountId), shown);

export function rememberPagesBefore(
  router: Pick<AnyRouter, 'subscribe'>,
  shownAccountId: () => string | undefined,
) {
  let openedBy: string | undefined;
  router.subscribe('onBeforeLoad', ({fromLocation: from, toLocation: to}) => {
    const shownId = shownAccountId();
    const isFromAnother = openedBy !== undefined && openedBy !== shownId;
    openedBy = shownId;
    const {__TSR_key: entry, __TSR_index: index} = to.state;
    if (!from || !entry || index < from.state.__TSR_index) return;
    const isReplaced = index === from.state.__TSR_index;
    const accountId = shownId ?? (isReplaced ? savedPages()?.accountId : undefined);
    if (!accountId || (isFromAnother && !isReplaced)) return;
    const pages = pagesOf(accountId);
    if (pageOf(pages, to)) return;
    const before =
      isReplaced || pathOf(from) === pathOf(to)
        ? pageOf(pages, from)
        : {index: from.state.__TSR_index, path: pathOf(from), search: from.search};
    if (!before) return;
    const kept = isReplaced ? pages.filter((page) => page !== before) : pages;
    savePages({accountId, pages: [...kept, {...before, entry}].slice(-ENTRIES_KEPT)});
  });
}
