import {pageNameOfDetails} from './details-address';

const APP_TITLE = 'Wisp';

const titleOf = (title: string) => ({meta: [{title}]});

type Page = {match: {search: Record<string, unknown>}};

const titleOfPage = (page: string | undefined) =>
  titleOf(page ? `${page} · ${APP_TITLE}` : APP_TITLE);

export const appHead = ({match}: Page) => titleOfPage(pageNameOfDetails(match.search));

export const pageHead =
  (page: string) =>
  ({match}: Page) =>
    titleOfPage(pageNameOfDetails(match.search) ?? page);
