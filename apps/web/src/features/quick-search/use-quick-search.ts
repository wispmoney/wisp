import {createContext, use} from 'react';

type QuickSearch = {
  open: (button: HTMLElement) => void;
  preload: () => void;
};

export const QuickSearchContext = createContext<QuickSearch | null>(null);

export const useQuickSearch = () => use(QuickSearchContext)!;
