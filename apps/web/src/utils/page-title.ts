export const APP_TITLE = 'Wisp';

type HeadContext = {match: {search: {settings?: unknown}}};

/** The tab's title: Settings while Settings is open over the page, which keeps its address. */
function titleOf(page: string | undefined, {match}: HeadContext) {
  const shown = match.search.settings ? 'Settings' : page;
  return {meta: [{title: shown ? `${shown} · ${APP_TITLE}` : APP_TITLE}]};
}

export const appHead = (context: HeadContext) => titleOf(undefined, context);

export function pageHead(page: string) {
  return (context: HeadContext) => titleOf(page, context);
}
