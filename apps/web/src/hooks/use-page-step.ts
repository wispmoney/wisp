import {useMatches} from '@tanstack/react-router';
import {useState} from 'react';

import type {PageStep} from '@/components/shared/layout/page-step-context';

import {isWide} from './use-is-wide';
import {useShownEntry} from './use-shown-entry';

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    screen?: 'settings' | 'documents' | 'add-data' | 'category' | 'stats';
    isUnderList?: boolean;
  }
  interface HistoryState {
    leadsBack?: boolean;
  }
}

type Page = {index: number; screen: string | undefined; isUnderList: boolean};

const isSamePage = (one: Page | null, other: Page | null) =>
  one?.index === other?.index &&
  one?.screen === other?.screen &&
  one?.isUnderList === other?.isUnderList;

function opensOver(top: Page, under: Page) {
  if (!top.screen) return false;
  if (top.screen !== under.screen) return true;
  return top.isUnderList && !under.isUnderList && !isWide();
}

function wayTo(next: Page, last: Page, leadsBack = false) {
  const canStepBack = last.index > 0;
  const isBack = next.index < last.index || (leadsBack && canStepBack);
  if (isBack && opensOver(last, next)) return 'back';
  return next.index > last.index && opensOver(next, last) ? 'on' : null;
}

export function usePageStep(isInApp: boolean): PageStep {
  const {__TSR_index: index, leadsBack} = useShownEntry();
  const screen = useMatches({
    select: (matches) => matches.find(({staticData}) => staticData.screen)?.staticData.screen,
  });
  const isUnderList = useMatches({
    select: (matches) => matches.some(({staticData}) => staticData.isUnderList),
  });
  const page = isInApp ? {index, screen, isUnderList} : null;
  const [shown, setShown] = useState<PageStep & {page: Page | null}>({page, way: null});
  if (!isSamePage(shown.page, page))
    setShown({page, way: page && shown.page && wayTo(page, shown.page, leadsBack)});
  return shown;
}
