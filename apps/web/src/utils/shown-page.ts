import type {HistoryState, RegisteredRouter} from '@tanstack/react-router';

import {withoutSlash} from './details-address';

type ShownPage = {
  pathname: string;
  search: Record<string, unknown>;
  state: HistoryState & {__TSR_index: number};
};

export function shownPage({state, latestLocation: latest}: RegisteredRouter): ShownPage {
  const {matches} = state;
  const {pathname, search} = matches[matches.length - 1]!;
  const isOtherLoading = withoutSlash(latest.pathname) !== withoutSlash(pathname);
  return isOtherLoading
    ? {pathname, search, state: matches[0]!.context.entry}
    : {pathname, search: latest.search, state: latest.state};
}
