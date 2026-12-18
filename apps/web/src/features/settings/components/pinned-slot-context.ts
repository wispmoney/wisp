import {createContext} from 'react';

export const PinnedSlotContext = createContext<{
  top: HTMLElement | null;
  bottom: HTMLElement | null;
}>({top: null, bottom: null});
