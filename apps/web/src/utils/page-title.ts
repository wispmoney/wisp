export const APP_TITLE = 'Wisp';

export function pageHead(page: string) {
  return () => ({meta: [{title: `${page} · ${APP_TITLE}`}]});
}
