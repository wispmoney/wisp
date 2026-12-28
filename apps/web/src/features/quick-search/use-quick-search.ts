import {createContext, use} from 'react';

type QuickSearch = {
  open: (opener: HTMLElement | null) => void;
  preload: () => void;
};

export const QuickSearchContext = createContext<QuickSearch | null>(null);

export const useQuickSearch = () => use(QuickSearchContext)!;
