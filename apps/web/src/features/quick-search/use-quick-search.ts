import {createContext, use} from 'react';

type QuickSearch = {
  open: (button: HTMLElement) => void;
  preload: () => void;
};

export const SEARCH_OPENER = {part: 'search', name: 'open'};

export const QuickSearchContext = createContext<QuickSearch | null>(null);

export const useQuickSearch = () => use(QuickSearchContext)!;
