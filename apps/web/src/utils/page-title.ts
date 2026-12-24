import {validateSettingsSearch} from '@/hooks/use-settings-view';

export const APP_TITLE = 'Wisp';

type HeadContext = {match: {search: Record<string, unknown>}};

function titleOf(page: string | undefined, {match}: HeadContext) {
  const shown = validateSettingsSearch(match.search).settings ? 'Settings' : page;
  return {meta: [{title: shown ? `${shown} · ${APP_TITLE}` : APP_TITLE}]};
}

export const appHead = (context: HeadContext) => titleOf(undefined, context);

export function pageHead(page: string) {
  return (context: HeadContext) => titleOf(page, context);
}
