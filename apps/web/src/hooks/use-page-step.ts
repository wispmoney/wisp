import {useMatches} from '@tanstack/react-router';
import {useState} from 'react';

import type {PageStep} from '@/components/shared/layout/page-step-context';

import {isWide} from './use-is-wide';
import {useShownEntry} from './use-shown-entry';

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    screen?: 'settings' | 'documents' | 'add-data' | 'category' | 'stats';
  }
}

type Page = {index: number; screen: string | undefined; route: string};

const isSamePage = (one: Page | null, other: Page | null) =>
  one?.index === other?.index && one?.screen === other?.screen && one?.route === other?.route;

const isAbove = ({route}: Page, below: Page) =>
  route !== '/' && route !== below.route && below.route.startsWith(route);

function opensOver(top: Page, under: Page) {
  if (!top.screen) return false;
  if (top.screen !== under.screen) return true;
  return isAbove(under, top) && !isWide();
}

function wayTo(next: Page, last: Page) {
  const isBack = next.index < last.index || isAbove(next, last);
  if (isBack && opensOver(last, next)) return 'back';
  return next.index > last.index && opensOver(next, last) ? 'on' : null;
}

export function usePageStep(isInApp: boolean): PageStep {
  const {__TSR_index: index} = useShownEntry();
  const screen = useMatches({
    select: (matches) => matches.find(({staticData}) => staticData.screen)?.staticData.screen,
  });
  const route = useMatches({select: (matches) => matches[matches.length - 1]?.routeId});
  const page = isInApp && route !== undefined ? {index, screen, route} : null;
  const [shown, setShown] = useState<{page: Page | null; step: PageStep}>({
    page,
    step: {way: null},
  });
  if (!isSamePage(shown.page, page)) {
    const way = page && shown.page && wayTo(page, shown.page);
    const isReplaced = page?.index === shown.page?.index;
    setShown({page, step: isReplaced && !way ? shown.step : {way}});
  }
  return shown.step;
}
